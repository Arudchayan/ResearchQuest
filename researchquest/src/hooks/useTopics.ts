import { logger } from "../utils/logger";
import { notifyTopicLinksChanged } from "../lib/topicLinkEvents";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { supabase } from "../lib/supabase";
import { useAppStore } from "../store/appStore";
import { hasSnapshot } from "../store/shellStore";
import { abortable, RowContractError, withDeadline } from "../lib/boundedRead";
import { describeReadFailure } from "../lib/readFailure";
import { awardXP, XP_REWARDS } from "../utils/gamification";
import { todayKey } from "../utils/time";
import { isLiveQuest as isLive, useQuestFailures } from "../lib/topicQuests";
import { useLocalDayKey } from "./useLocalDayKey";
import type {
  TopicWithCounts,
  TopicEntityType,
  TopicQuestWithTopic,
} from "../types/database";
import { useShallow } from "zustand/react/shallow";
import type { TopicLookup } from "../components/topics/useTopicRoute";
import { isMissingColumn, isTopicKind, useTopicKindStore, type TopicKind } from "../store/topicKindStore";

interface TopicRow extends TopicWithCounts {
  topic_notes?: { count: number | null }[];
  topic_papers?: { count: number | null }[];
  topic_ideas?: { count: number | null }[];
}

interface TopicQuestRow extends TopicQuestWithTopic {
  topics?: {
    id: string;
    name: string;
    updated_at: string;
  };
}

const MAX_PROGRESS_ATTEMPTS = 5;

export const TOPIC_SELECT =
  "*, topic_notes(count), topic_papers(count), topic_ideas(count)";
export const QUEST_SELECT = "*, topics(id, name, updated_at)";

const ENTITY_TABLE: Record<TopicEntityType, string> = {
  note: "topic_notes",
  paper: "topic_papers",
  idea: "topic_ideas",
};

const ENTITY_COLUMN: Record<TopicEntityType, string> = {
  note: "note_id",
  paper: "paper_id",
  idea: "idea_id",
};

// Global caches to persist across hook instances/remounts
const globalLinkCache = new Map<string, string[]>();
const fetchedUsers = new Set<string>();
// Users with an auto review-quest insert currently awaiting the server.
const questInsertsInFlight = new Set<string>();
let importRefreshVersion = 0;

// Every mounted instance holds its own quest list; new suggestions go to all.
const questListeners = new Set<(quest: TopicQuestWithTopic) => void>();

/** One review suggestion at a time across tabs, where the browser can lock. */
function exclusively(name: string, run: () => Promise<void>): Promise<void> {
  return navigator.locks ? navigator.locks.request(name, run) : run();
}

export function resetTopicsCache() {
  fetchedUsers.clear();
  importRefreshVersion++;
}

function coerceCount(value?: { count: number | null }[]): number {
  if (!value || value.length === 0) return 0;
  const first = value[0];
  if (!first || first.count == null) return 0;
  return first.count;
}

function mapTopicRow(row: TopicRow): TopicWithCounts {
  return {
    id: row.id,
    user_id: row.user_id,
    name: row.name,
    ...(row.description !== undefined ? { description: row.description } : {}),
    ...(row.kind !== undefined ? { kind: isTopicKind(row.kind) ? row.kind : null } : {}),
    created_at: row.created_at,
    updated_at: row.updated_at,
    note_count: coerceCount(row.topic_notes),
    paper_count: coerceCount(row.topic_papers),
    idea_count: coerceCount(row.topic_ideas),
  };
}

/**
 * Copies kinds chosen before `topics.kind` existed to the account. Only rows the
 * server still has unclassified are written, so an explicit server choice wins.
 */
async function adoptLocalKinds(userId: string, topics: TopicWithCounts[]) {
  const { kinds } = useTopicKindStore.getState();
  for (const { id, kind } of topics) {
    const local = kinds[id];
    // `undefined` means the column does not exist yet; keep the local value.
    if (kind !== null || !local || local === "research") continue;
    const { data, error } = await supabase
      .from("topics")
      .update({ kind: local })
      .eq("id", id)
      .eq("user_id", userId)
      .is("kind", null)
      .select("id");
    const current = useAppStore.getState().topics.find((topic) => topic.id === id);
    if (!error && data?.length && current && !current.kind) {
      useAppStore.getState().upsertTopic({ ...current, kind: local });
    }
  }
}

function isTopicRow(value: unknown): value is TopicRow {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record["id"] === "string" &&
    typeof record["user_id"] === "string" &&
    typeof record["name"] === "string" &&
    typeof record["created_at"] === "string" &&
    typeof record["updated_at"] === "string"
  );
}

function mapQuestRow(row: TopicQuestRow): TopicQuestWithTopic {
  const resolvedTopic = row.topics
    ? {
        id: row.topics.id,
        name: row.topics.name,
        updated_at: row.topics.updated_at,
      }
    : row.topic;

  return {
    id: row.id,
    user_id: row.user_id,
    topic_id: row.topic_id,
    objective: row.objective,
    target_count: row.target_count,
    progress_count: row.progress_count,
    ...(row.due_date !== undefined ? { due_date: row.due_date } : {}),
    status: row.status,
    created_at: row.created_at,
    updated_at: row.updated_at,
    ...(resolvedTopic ? { topic: resolvedTopic } : {}),
  };
}

/** A delayed mutation or CAS re-read cannot rewind this quest's visible progress. */
function applyQuestProgress(quests: TopicQuestWithTopic[], incoming: TopicQuestWithTopic): TopicQuestWithTopic[] {
  const current = quests.find(q => q.id === incoming.id);
  if (!current || current.user_id !== incoming.user_id ||
      (current.status !== "active" && incoming.status === "active") ||
      current.progress_count > incoming.progress_count ||
      (current.progress_count === incoming.progress_count &&
        current.status === incoming.status &&
        Date.parse(current.updated_at) > Date.parse(incoming.updated_at))) return quests;
  return quests.map(q => q === current ? incoming : q);
}

/** `due_date` is a calendar day on the user's device, never a UTC instant. */
function getDueDate(daysAhead: number): string {
  const date = new Date();
  date.setDate(date.getDate() + daysAhead);
  return todayKey(date);
}

export interface UseTopicsOptions {
  /**
   * OWNERSHIP: topics (sole owner)
   *
   * The owner instance is the exclusive producer of the canonical Zustand
   * topics list: it hydrates on mount, listens to the store-level retry
   * counter (retryDataSync("topics")), and force-refreshes after a cache
   * reset. Non-owner consumers (TopicsView, TopicSelector) read the same
   * canonical list without issuing their own list fetches.
   */
  owner?: boolean;
}

export function useTopics(
  userId: string | undefined,
  { owner = true }: UseTopicsOptions = {},
) {
  const {
    topics,
    setTopics,
    upsertTopic,
    removeTopic,
    setSelectedTopic,
    setTopicsLoading,
    setDataSyncError,
    topicsRetryVersion,
    storeTopicsLoading,
  } =
    useAppStore(
      useShallow((state) => ({
        topics: state.topics,
        setTopics: state.setTopics,
        upsertTopic: state.upsertTopic,
        removeTopic: state.removeTopic,
        setSelectedTopic: state.setSelectedTopic,
        setTopicsLoading: state.setTopicsLoading,
        setDataSyncError: state.setDataSyncError,
        topicsRetryVersion: state.dataSyncRetryCounters?.topics ?? 0,
        storeTopicsLoading: state.topicsLoading,
      })),
    );

  // Item 32: the store holds the canonical array (sorted desc by updated_at
  // at write time), so no Object.values conversion happens here.
  const [localTopicsLoading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [quests, setQuests] = useState<TopicQuestWithTopic[]>([]);
  const [questsLoading, setQuestsLoading] = useState(false);
  // Set only after a successful quest read for this user: the auto-created
  // review quest must never be inserted from an unloaded (empty) list.
  const [questsReadFor, setQuestsReadFor] = useState<string | null>(null);

  const previousRetryVersion = useRef(topicsRetryVersion);
  // Stale-response guards: every list fetch bumps the generation; only the
  // latest generation for the current user may commit results, so late
  // in-flight responses cannot overwrite newer topic state or another user's.
  const topicFetchGeneration = useRef(0);
  const userIdRef = useRef(userId);
  userIdRef.current = userId;

  const fetchTopics = useCallback(
    async (force = false) => {
      if (!owner) return;
      if (!userId) {
        setTopics([]);
        setLoading(false);
        setTopicsLoading(false);
        return;
      }

      // Optimization: Check if topics are already loaded
      const currentTopics = useAppStore.getState().topics;
      if (!force) {
        // If we have fetched for this user before, skip (handles empty state)
        // Or if store has topics for this user (handles persistence)
        if (
          fetchedUsers.has(userId) ||
          (currentTopics.length > 0 && currentTopics[0]?.user_id === userId)
        ) {
          setLoading(false);
          setTopicsLoading(false);
          return;
        }
      }

      // Capture the request identity so a late response is discarded if a
      // newer fetch or a user switch happened while it was in flight.
      const generation = ++topicFetchGeneration.current;
      const requestUserId = userId;

      // Only a list with nothing to show is loading; otherwise this is a refresh.
      const firstLoad = !hasSnapshot(useAppStore.getState().dataSyncStatus.topics) &&
        currentTopics[0]?.user_id !== userId;
      setLoading(firstLoad);
      setTopicsLoading(firstLoad);
      useAppStore.getState().beginDataSync("topics");
      let data: unknown;
      let fetchError: unknown;
      try {
        ({ data, error: fetchError } = await withDeadline((signal) => abortable(supabase
          .from("topics")
          .select(TOPIC_SELECT)
          .eq("user_id", userId)
          .order("updated_at", { ascending: false }), signal)));
      } catch (thrown) {
        fetchError = thrown;
      }

      if (
        generation !== topicFetchGeneration.current ||
        requestUserId !== userIdRef.current
      ) {
        // Stale response — a newer fetch or user switch superseded it.
        return;
      }

      const rows = Array.isArray(data) ? data.filter(isTopicRow) : [];
      if (!fetchError && data != null && (!Array.isArray(data) || rows.length !== data.length)) {
        fetchError = new RowContractError(rows);
        rows.forEach((row) => upsertTopic(mapTopicRow(row)));
      }

      if (fetchError) {
        logger.error("Failed to fetch topics:", fetchError);
        const [message, kind] = describeReadFailure("topics", fetchError);
        setError(message);
        setDataSyncError("topics", message, kind);
      } else {
        const mapped = rows.map((row) => mapTopicRow(row));
        setTopics(mapped);
        fetchedUsers.add(userId);
        setError(null);
        useAppStore.getState().markDataSynced("topics");
        void adoptLocalKinds(userId, mapped);
      }

      setLoading(false);
      setTopicsLoading(false);
    },
    [owner, setTopics, upsertTopic, setTopicsLoading, setDataSyncError, userId],
  );

  const fetchTopicById = useCallback(
    async (topicId: string): Promise<TopicLookup | undefined> => {
      if (!userId) return;

      const { data, error: fetchError } = await supabase
        .from("topics")
        .select(TOPIC_SELECT)
        .eq("user_id", userId)
        .eq("id", topicId)
        .maybeSingle();

      if (fetchError) {
        logger.error(
          "Failed to refresh topic:",
          fetchError.message || "Unknown error",
        );
        return "error";
      }

      if (data && isTopicRow(data)) {
        const mapped = mapTopicRow(data);
        upsertTopic(mapped);
        const currentSelected = useAppStore.getState().selectedTopic;
        if (currentSelected?.id === mapped.id) {
          setSelectedTopic(mapped);
        }
        return "found";
      }
      return "missing";
    },
    [setSelectedTopic, upsertTopic, userId],
  );

  const fetchQuests = useCallback(async () => {
    if (!userId) {
      setQuests([]);
      return;
    }
    setQuestsLoading(true);
    const { data, error: questError } = await supabase
      .from("topic_quests")
      .select(QUEST_SELECT)
      .eq("user_id", userId)
      .order("created_at", { ascending: false });

    if (questError) {
      logger.error(
        "Failed to fetch topic quests:",
        questError.message || "Unknown error",
      );
    } else {
      const questRows = (data || []).map((row) =>
        mapQuestRow(row as TopicQuestRow),
      );
      setQuests(questRows);
      setQuestsReadFor(userId);
    }
    setQuestsLoading(false);
  }, [userId]);

  const ensureActiveQuest = useCallback(async () => {
    if (!owner || !userId || topics.length === 0) return;
    if (questsReadFor !== userId) return;
    // One insertion at a time per user, across every mounted useTopics.
    if (questInsertsInFlight.has(userId)) return;
    if (quests.some(isLive)) return;

    const sortedTopics = [...topics].sort((a, b) =>
      // Optimization: Use direct string comparison for ISO dates
      a.updated_at > b.updated_at ? 1 : a.updated_at < b.updated_at ? -1 : 0
    );
    const targetTopic = sortedTopics[0];
    if (!targetTopic) return;
    const objective = `Review and enrich "${targetTopic.name}"`;
    questInsertsInFlight.add(userId);
    try {
      await exclusively(`rq-topic-quest-${userId}`, async () => {
        // This list may be old: another tab can have added one since.
        const stored = await supabase
          .from("topic_quests")
          .select(QUEST_SELECT)
          .eq("user_id", userId)
          .eq("status", "active");
        let data: unknown = ((stored.data ?? []) as TopicQuestRow[]).find(isLive);
        let insertError = stored.error;
        if (!data && !insertError) {
          ({ data, error: insertError } = await supabase
            .from("topic_quests")
            .insert({
              user_id: userId,
              topic_id: targetTopic.id,
              objective,
              target_count: 1,
              due_date: getDueDate(3),
              // Said here as well as by the column defaults: a row read back
              // without them is not live, and would be suggested over and over.
              progress_count: 0,
              status: "active",
            })
            .select(QUEST_SELECT)
            .single());
        }

        if (insertError) {
          logger.error(
            "Failed to create topic quest:",
            insertError.message || "Unknown error",
          );
          return;
        }

        if (data) {
          const quest = mapQuestRow(data as TopicQuestRow);
          questListeners.forEach((add) => add(quest));
        }
      });
    } finally {
      questInsertsInFlight.delete(userId);
    }
  }, [owner, quests, questsReadFor, topics, userId]);

  // Refs to track if we need a force-refresh after cache reset
  const prevImportVersion = useRef(importRefreshVersion);

  useEffect(() => {
    if (!owner) return;
    const isForce = importRefreshVersion !== prevImportVersion.current;
    prevImportVersion.current = importRefreshVersion;
    void fetchTopics(isForce);
  }, [fetchTopics, importRefreshVersion, owner]);

  useEffect(() => {
    if (!owner) return;
    if (topicsRetryVersion === previousRetryVersion.current) return;
    previousRetryVersion.current = topicsRetryVersion;
    void fetchTopics(true);
  }, [fetchTopics, owner, topicsRetryVersion]);

  useEffect(() => {
    void fetchQuests();
  }, [fetchQuests]);

  useEffect(() => {
    const add = (quest: TopicQuestWithTopic) => {
      if (quest.user_id !== userId) return;
      setQuests((prev) => (prev.some((q) => q.id === quest.id) ? prev : [quest, ...prev]));
    };
    questListeners.add(add);
    return () => {
      questListeners.delete(add);
    };
  }, [userId]);

  // `today` re-runs this at local midnight, when the last suggestion can lapse.
  const today = useLocalDayKey();
  useEffect(() => {
    if (!owner) return;
    void ensureActiveQuest();
  }, [ensureActiveQuest, owner, today]);

  const createTopic = useCallback(
    async (topicData: { name: string; description?: string; kind?: TopicKind }) => {
      if (!userId) {
        toast.error("You must be logged in to create topics");
        return null;
      }

      if (topicData.name.length > 50) {
        toast.error("Topic name is too long");
        return null;
      }

      if (topicData.description && topicData.description.length > 500) {
        toast.error("Topic description is too long");
        return null;
      }

      const payload = {
        user_id: userId,
        name: topicData.name.trim(),
        description: topicData.description?.trim() || null,
      };

      const insert = (row: Record<string, unknown>) =>
        supabase.from("topics").insert(row).select("*").single();
      const { kind } = topicData;
      let { data, error: insertError } = await insert(kind ? { ...payload, kind } : payload);
      if (kind && isMissingColumn(insertError)) {
        ({ data, error: insertError } = await insert(payload));
        if (data) useTopicKindStore.getState().setKind(data.id, kind);
      }

      if (insertError) {
        logger.error(
          "Failed to create topic:",
          insertError.message || "Unknown error",
        );
        toast.error(insertError.message);
        return null;
      }

      const mapped = mapTopicRow(data as TopicRow);
      upsertTopic(mapped);
      setSelectedTopic(mapped);
      toast.success("Topic created");
      await awardXP(userId, XP_REWARDS.CREATE_TOPIC, "create_topic");
      void ensureActiveQuest();
      void fetchTopicById(mapped.id);
      return mapped;
    },
    [ensureActiveQuest, fetchTopicById, setSelectedTopic, upsertTopic, userId],
  );

  const adjustCounts = useCallback(
    (topicId: string, delta: Partial<Record<TopicEntityType, number>>) => {
      const topic = useAppStore.getState().topics.find((t) => t.id === topicId);
      if (!topic) return;
      const updated: TopicWithCounts = {
        ...topic,
        note_count: topic.note_count + (delta.note ?? 0),
        paper_count: topic.paper_count + (delta.paper ?? 0),
        idea_count: topic.idea_count + (delta.idea ?? 0),
      };
      upsertTopic(updated);
      const currentSelected = useAppStore.getState().selectedTopic;
      if (currentSelected?.id === topicId) {
        setSelectedTopic(updated);
      }
    },
    [setSelectedTopic, upsertTopic],
  );

  const incrementQuestProgress = useCallback(
    async (topicId: string, stillCurrent?: () => boolean) => {
      if (!userId || (stillCurrent && !stillCurrent())) return;
      const active = quests.find(
        (quest) => quest.topic_id === topicId && isLive(quest),
      );
      if (!active) return;
      // Compare-and-set on the progress we read: a concurrent increment from
      // another tab makes this update match no row, so we re-read the stored
      // quest and apply our increment on top of it instead of overwriting it.
      let base: TopicQuestWithTopic = active;
      let data: unknown = null;
      let nextStatus = base.status;
      const failedFrom = useQuestFailures.getState()[active.id];
      const settle = (failed?: number) => {
        if (!stillCurrent || stillCurrent()) useQuestFailures.setState({ [active.id]: failed });
      };
      const fail = (error: { message?: string } | null) => {
        logger.error("Failed to update quest progress:", error?.message || "Unknown error");
        settle(failedFrom ?? base.progress_count);
      };
      const reread = async () => {
        const { data: fresh, error } = await supabase
          .from("topic_quests")
          .select(QUEST_SELECT)
          .eq("id", active.id)
          .maybeSingle();
        if (stillCurrent && !stillCurrent()) return false;
        if (error || !fresh) {
          fail(error);
          return false;
        }
        const quest = mapQuestRow(fresh as TopicQuestRow);
        base = quest;
        setQuests((prev) => applyQuestProgress(prev, quest));
        return true;
      };
      // A failed write may have reached the server with only its answer lost:
      // read first, and count nothing if the quest has already moved on.
      if (failedFrom !== undefined) {
        if (!(await reread())) return;
        if (base.progress_count > failedFrom) return settle();
      }
      for (let attempt = 0; attempt < MAX_PROGRESS_ATTEMPTS && !data; attempt += 1) {
        if (stillCurrent && !stillCurrent()) return;
        if (base.status !== "active" || base.progress_count >= base.target_count) return settle();
        const nextProgress = Math.min(base.progress_count + 1, base.target_count);
        nextStatus = nextProgress >= base.target_count ? "completed" : base.status;

        const { data: updated, error: progressError } = await supabase
          .from("topic_quests")
          .update({
            progress_count: nextProgress,
            status: nextStatus,
          })
          .eq("id", active.id)
          .eq("status", "active")
          .eq("progress_count", base.progress_count)
          .select(QUEST_SELECT)
          .maybeSingle();

        // The compare-and-set may already have committed. A retired receipt
        // must not retry it, settle client state or begin another award.
        if (stillCurrent && !stillCurrent()) return;
        if (progressError) return fail(progressError);
        if (updated) {
          data = updated;
          break;
        }

        if (!(await reread())) return;
      }

      // Every attempt lost the race to another writer.
      if (!data) return fail(null);
      settle();
      if (data) {
        const quest = mapQuestRow(data as TopicQuestRow);
        setQuests((prev) => applyQuestProgress(prev, quest));
        if (nextStatus === "completed") {
          if (stillCurrent) {
            if (!stillCurrent()) return;
            await awardXP(userId, XP_REWARDS.COMPLETE_TOPIC_QUEST, "complete_topic_quest", { stillCurrent });
          } else {
            await awardXP(userId, XP_REWARDS.COMPLETE_TOPIC_QUEST, "complete_topic_quest");
          }
          if (!stillCurrent || stillCurrent()) toast.success("Topic quest completed!");
        }
      }
    },
    [quests, userId],
  );

  const updateTopic = useCallback(
    async (
      topicId: string,
      updates: { name?: string; description?: string; kind?: TopicKind },
    ) => {
      if (!userId) {
        toast.error("You must be logged in to update topics");
        return false;
      }

      if (updates.name && updates.name.length > 50) {
        toast.error("Topic name is too long");
        return false;
      }

      if (updates.description && updates.description.length > 500) {
        toast.error("Topic description is too long");
        return false;
      }

      const payload: Record<string, unknown> = {};
      if (typeof updates.name === "string") {
        payload["name"] = updates.name.trim();
      }
      if (typeof updates.description === "string") {
        payload["description"] = updates.description.trim() || null;
      }

      const update = () =>
        supabase.from("topics").update(payload).eq("id", topicId).eq("user_id", userId);
      if (updates.kind) payload["kind"] = updates.kind;
      let { error: updateError } = await update();
      if (updates.kind && isMissingColumn(updateError)) {
        // Before the column exists the kind stays on this device, as before.
        useTopicKindStore.getState().setKind(topicId, updates.kind);
        delete payload["kind"];
        updateError = Object.keys(payload).length > 0 ? (await update()).error : null;
      }

      if (updateError) {
        logger.error(
          "Failed to update topic:",
          updateError.message || "Unknown error",
        );
        toast.error(updateError.message);
        return false;
      }

      await fetchTopicById(topicId);
      await incrementQuestProgress(topicId);
      await awardXP(userId, XP_REWARDS.UPDATE_TOPIC, "update_topic");
      toast.success("Topic updated");
      return true;
    },
    [fetchTopicById, incrementQuestProgress, userId],
  );

  const deleteTopic = useCallback(
    async (topicId: string) => {
      if (!userId) {
        toast.error("You must be logged in to delete topics");
        return false;
      }

      const { error: deleteError } = await supabase
        .from("topics")
        .delete()
        .eq("id", topicId)
        .eq("user_id", userId);

      if (deleteError) {
        logger.error(
          "Failed to delete topic:",
          deleteError.message || "Unknown error",
        );
        toast.error(deleteError.message);
        return false;
      }

      removeTopic(topicId);
      notifyTopicLinksChanged();

      globalLinkCache.forEach((ids, key) => {
        if (key.startsWith(userId + ":") && ids.includes(topicId)) {
          globalLinkCache.set(
            key,
            ids.filter((id) => id !== topicId),
          );
        }
      });

      const currentSelected = useAppStore.getState().selectedTopic;
      if (currentSelected?.id === topicId) {
        setSelectedTopic(null);
      }
      setQuests((prev) => prev.filter((quest) => quest.topic_id !== topicId));
      void ensureActiveQuest();
      toast.success("Topic deleted");
      return true;
    },
    [ensureActiveQuest, removeTopic, setSelectedTopic, userId],
  );

  const attachTopicToEntity = useCallback(
    async (topicId: string, entityId: string, entityType: TopicEntityType, stillCurrent?: () => boolean) => {
      if (stillCurrent && !stillCurrent()) return false;
      if (!userId) {
        toast.error("You must be logged in to link topics");
        return false;
      }

      const table = ENTITY_TABLE[entityType];
      const column = ENTITY_COLUMN[entityType];
      const payload: Record<string, unknown> = {
        topic_id: topicId,
        [column]: entityId,
        user_id: userId,
      };

      // ON CONFLICT DO NOTHING: only a genuinely new junction row is returned,
      // so a link another tab already created never double-counts.
      const { data: insertedRows, error: upsertError } = await supabase
        .from(table)
        .upsert(payload, { onConflict: `topic_id,${column}`, ignoreDuplicates: true })
        .select(column);

      // An accepted link can outlive the initiating view. Don't apply stale
      // client counts, quest/XP or toasts to a switched owner/topic receipt.
      if (stillCurrent && !stillCurrent()) {
        if (!upsertError) globalLinkCache.delete(`${userId}:${entityType}:${entityId}`);
        return !upsertError;
      }
      if (upsertError) {
        logger.error(
          "Failed to link topic:",
          upsertError.message || "Unknown error",
        );
        toast.error(upsertError.message);
        return false;
      }

      const cacheKey = `${userId}:${entityType}:${entityId}`;
      const cached = globalLinkCache.get(cacheKey) || [];
      if (!cached.includes(topicId)) {
        globalLinkCache.set(cacheKey, [...cached, topicId]);
      }
      notifyTopicLinksChanged();

      if (!insertedRows || insertedRows.length === 0) {
        toast.info("Already linked to this topic");
        return true;
      }

      adjustCounts(topicId, { [entityType]: 1 });

      await incrementQuestProgress(topicId, stillCurrent);
      if (stillCurrent) {
        if (!stillCurrent()) return true;
        await awardXP(userId, XP_REWARDS.TAG_ENTITY_WITH_TOPIC, "tag_entity_with_topic", { stillCurrent });
      } else {
        await awardXP(userId, XP_REWARDS.TAG_ENTITY_WITH_TOPIC, "tag_entity_with_topic");
      }
      return true;
    },
    [adjustCounts, incrementQuestProgress, userId],
  );

  const detachTopicFromEntity = useCallback(
    async (topicId: string, entityId: string, entityType: TopicEntityType) => {
      if (!userId) {
        toast.error("You must be logged in to unlink topics");
        return false;
      }

      const table = ENTITY_TABLE[entityType];
      const column = ENTITY_COLUMN[entityType];

      const { data: removedRows, error: deleteError } = await supabase
        .from(table)
        .delete()
        .eq("topic_id", topicId)
        .eq(column, entityId)
        .eq("user_id", userId)
        .select(column);

      if (deleteError) {
        logger.error(
          "Failed to unlink topic:",
          deleteError.message || "Unknown error",
        );
        toast.error(deleteError.message);
        return false;
      }

      // Only a row this call actually removed lowers the count; a link another
      // tab already removed leaves the total untouched.
      if (removedRows && removedRows.length > 0) {
        adjustCounts(topicId, { [entityType]: -removedRows.length });
      }

      const cacheKey = `${userId}:${entityType}:${entityId}`;
      const cached = globalLinkCache.get(cacheKey);
      if (cached) {
        globalLinkCache.set(
          cacheKey,
          cached.filter((id) => id !== topicId),
        );
      }
      notifyTopicLinksChanged();

      return true;
    },
    [adjustCounts, userId],
  );

  const getTopicIdsForEntity = useCallback(
    async (entityId: string, entityType: TopicEntityType) => {
      if (!userId) return [];

      const cacheKey = `${userId}:${entityType}:${entityId}`;
      const cached = globalLinkCache.get(cacheKey);
      if (cached) {
        return cached;
      }

      const table = ENTITY_TABLE[entityType];
      const column = ENTITY_COLUMN[entityType];
      const { data, error: fetchError } = await supabase
        .from(table)
        .select("topic_id")
        .eq(column, entityId)
        .eq("user_id", userId);

      if (fetchError) {
        logger.error(
          "Failed to fetch topic links:",
          fetchError.message || "Unknown error",
        );
        return [];
      }

      const topicIds = (data || []).map((row) => row.topic_id);

      // Prevent memory leaks
      if (globalLinkCache.size > 1000) {
        globalLinkCache.clear();
      }
      globalLinkCache.set(cacheKey, topicIds);
      return topicIds;
    },
    [userId],
  );

  const activeQuest = useMemo(
    () => quests.find(isLive) || null,
    [quests],
  );

  // Non-owners surface the canonical store loading state (set by the owner);
  // the owner keeps its own local state, unchanged.
  const loading = owner ? localTopicsLoading : storeTopicsLoading;

  return {
    topics,
    loading,
    error,
    createTopic,
    updateTopic,
    deleteTopic,
    attachTopicToEntity,
    detachTopicFromEntity,
    getTopicIdsForEntity,
    fetchTopics,
    fetchTopicById,
    quests,
    questsLoading,
    activeQuest,
    refreshQuests: fetchQuests,
    advanceQuest: incrementQuestProgress,
  };
}
