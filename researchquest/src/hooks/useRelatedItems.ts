import { useEffect, useState, useMemo, useCallback, useRef } from "react";
import { supabase } from "../lib/supabase";
import { useAppStore } from "../store/appStore";
import { deriveTitleFromMarkdown } from "../utils/text";
import { logger } from "../utils/logger";
import { TOPIC_LINKS_CHANGED } from "../lib/topicLinkEvents";

export interface RelatedItem {
  id: string;
  title: string;
  type: "note" | "paper" | "idea";
  sharedTopics: number;
  /** The shared topics that are loaded, ordered by name. */
  topics: Array<{ id: string; name: string }>;
  updated_at: string;
}

interface RelatedLink {
  id: string;
  type: "note" | "paper" | "idea";
  topicIds: string[];
}

const LINK_CONFIG = [
  { type: "note", table: "topic_notes", idColumn: "note_id" },
  { type: "paper", table: "topic_papers", idColumn: "paper_id" },
  { type: "idea", table: "topic_ideas", idColumn: "idea_id" },
] as const;

export type RelatedItemType = RelatedItem["type"];

type RelatedTitle = { title: string; updated_at: string };

interface RelatedLinksResult {
  /** Minimal owner-scoped metadata for links outside the current library page. */
  titles: Map<string, RelatedTitle>;
  links: RelatedLink[];
  /** The record's own topic lookup failed, so nothing is known about its connections. */
  failed: boolean;
  /** Types whose connection read failed while other types loaded. */
  unavailableTypes: RelatedItemType[];
}

const EMPTY_LINKS: RelatedLink[] = [];
const EMPTY_TYPES: RelatedItemType[] = [];
const EMPTY_RESULT: RelatedLinksResult = {
  links: EMPTY_LINKS,
  titles: new Map(),
  failed: false,
  unavailableTypes: EMPTY_TYPES,
};

const PLACEHOLDER_UUID = "00000000-0000-0000-0000-000000000000";

async function loadRelatedLinks(
  entityId: string,
  entityType: "note" | "paper" | "idea",
  userId: string,
): Promise<RelatedLinksResult> {
  // First, get the topics for the current entity
  const { table: topicTable, idColumn: entityColumn } = LINK_CONFIG.find(
    (c) => c.type === entityType,
  )!;

  const { data: currentTopics, error: topicsError } = await supabase
    .from(topicTable)
    .select("topic_id")
    .eq(entityColumn, entityId)
    .eq("user_id", userId);

  // A failed lookup is not "no topics": report it so the panel can offer a retry.
  if (topicsError || !currentTopics) {
    return { ...EMPTY_RESULT, failed: true };
  }
  if (currentTopics.length === 0) return EMPTY_RESULT;

  const topicIds = currentTopics.map((t) => t.topic_id);

  // Now find other entities that share these topics
  const linkMap = new Map<string, RelatedLink>();

  // First fetch relationship IDs; hydrate only absent titles after this read.
  // Neither step subscribes to store updates, so typing cannot trigger network reads.
  const results = await Promise.all(
    LINK_CONFIG.map(({ type, table, idColumn }) =>
      supabase
        .from(table)
        .select(`${idColumn}, topic_id`)
        .in("topic_id", topicIds)
        .eq("user_id", userId)
        .neq(idColumn, entityType === type ? entityId : PLACEHOLDER_UUID),
    ),
  );

  const unavailableTypes: RelatedItemType[] = [];
  for (let i = 0; i < LINK_CONFIG.length; i++) {
    const { type, idColumn } = LINK_CONFIG[i]!;
    const { data, error } = results[i]!;
    if (error || !data) {
      unavailableTypes.push(type);
      continue;
    }
    // ponytail: rows are typed per-table by the dynamic select string; index by column name
    for (const link of data as { [key: string]: string }[]) {
      const key = `${type}-${link[idColumn]}`;
      const existing = linkMap.get(key);
      if (existing) existing.topicIds.push(link.topic_id!);
      else linkMap.set(key, { id: link[idColumn]!, type, topicIds: [link.topic_id!] });
    }
  }

  return {
    links: Array.from(linkMap.values()),
    titles: new Map(),
    failed: false,
    unavailableTypes,
  };
}

/** Read only titles, never whole documents or newly discovered IDs. One
 * bounded batch at a time per record kind; existing in-memory rows win. */
async function hydrateMissingTitles(result: RelatedLinksResult, userId: string, isCurrent: () => boolean) {
  const state = useAppStore.getState();
  const unavailable = new Set(result.unavailableTypes);
  const titles = new Map<string, RelatedTitle>();
  await Promise.all(LINK_CONFIG.map(async ({ type }) => {
    const cached = new Set(state[`${type}s`].filter(row => row.user_id === userId).map(row => row.id));
    const missing = result.links.filter(link => link.type === type && !cached.has(link.id)).map(link => link.id);
    for (let offset = 0; offset < missing.length && isCurrent(); offset += 100) {
      const ids = missing.slice(offset, offset + 100);
      const requested = new Set(ids);
      try {
        const { data, error } = await supabase.from(`${type}s`)
          .select("id,user_id,title,updated_at").eq("user_id", userId).in("id", ids);
        if (!isCurrent()) return;
        if (!error && data) {
          for (const row of data) {
            if (row.user_id !== userId || !requested.has(row.id)) continue;
            titles.set(`${type}-${row.id}`, {
              title: row.title?.trim() || `Untitled ${type}`,
              updated_at: row.updated_at,
            });
            requested.delete(row.id);
          }
        }
      } catch {
        // A failed title lookup must not discard the other related records.
      }
      if (requested.size) unavailable.add(type);
    }
  }));
  return { ...result, titles, unavailableTypes: LINK_CONFIG.map(c => c.type).filter(type => unavailable.has(type)) };
}

function ownerRows<T extends { id: string; user_id: string }>(rows: T[], userId: string | undefined) {
  const result = new Map<string, T>();
  for (const row of rows) {
    if (row.user_id === userId) result.set(row.id, row);
  }
  return result;
}

export function useRelatedItems(
  entityId: string | null,
  entityType: "note" | "paper" | "idea" | null,
  userId: string | undefined,
  options: { enabled?: boolean } = {},
) {
  const { enabled = true } = options;
  // Store only the structural relationship data (IDs and counts), not the full objects
  // Results and loading are tagged with the identity they were requested for,
  // so a late response for a previous record can never be shown for the current one.
  const requestKey = `${entityType ?? ""}:${entityId ?? ""}:${userId ?? ""}`;
  const [linkState, setLinkState] = useState<
    RelatedLinksResult & { key: string }
  >({ key: "", ...EMPTY_RESULT });
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const latestRequest = useRef(0);
  const current = enabled && linkState.key === requestKey ? linkState : EMPTY_RESULT;
  const relatedLinks = current.links;
  const loading = enabled && loadingKey === requestKey;

  // Subscribe to store updates for hydration
  const notes = useAppStore((state) => state.notes);
  const papers = useAppStore((state) => state.papers);
  const ideas = useAppStore((state) => state.ideas);
  const topics = useAppStore((state) => state.topics);

  /** `quiet` keeps the current list on screen while it is re-read. */
  const fetchRelatedLinks = useCallback(async (quiet = false) => {
    const requestId = ++latestRequest.current;
    const isCurrent = () => latestRequest.current === requestId;
    const publish = (result: RelatedLinksResult) => {
      if (!isCurrent()) return;
      setLinkState({ key: requestKey, ...result });
      setLoadingKey(null);
    };

    if (!enabled) {
      setLoadingKey(null);
      return;
    }

    if (!entityId || !entityType || !userId) {
      publish(EMPTY_RESULT);
      return;
    }

    if (!quiet) setLoadingKey(requestKey);

    try {
      const result = await loadRelatedLinks(entityId, entityType, userId);
      if (!isCurrent()) return;
      if (!result.links.length) {
        publish(result);
        return;
      }
      // Relationship IDs are ready before title enrichment. Show local rows
      // immediately and retain previously read titles for still-linked IDs
      // during a retry. Only the current request may publish either phase.
      setLinkState(previous => ({
        ...result,
        key: requestKey,
        titles: previous.key === requestKey ? previous.titles : result.titles,
        unavailableTypes: previous.key === requestKey
          ? [...new Set([...previous.unavailableTypes, ...result.unavailableTypes])]
          : result.unavailableTypes,
      }));
      setLoadingKey(requestKey);
      publish(await hydrateMissingTitles(result, userId, isCurrent));
    } catch (error) {
      if (!isCurrent()) return;
      logger.error("Error fetching related items", error);
      publish({ ...EMPTY_RESULT, failed: true });
    }
  }, [entityId, entityType, userId, enabled, requestKey]); // No dependencies on store data!

  // Effect to fetch links. Only runs when entity changes (or userId).
  // Cleanup supersedes any in-flight request so its completion is ignored.
  useEffect(() => {
    void fetchRelatedLinks();
    const onTopicLinksChanged = () => void fetchRelatedLinks(true);
    window.addEventListener(TOPIC_LINKS_CHANGED, onTopicLinksChanged);
    return () => {
      window.removeEventListener(TOPIC_LINKS_CHANGED, onTopicLinksChanged);
      latestRequest.current++;
    };
  }, [fetchRelatedLinks]);

  // Prefer current local records; use display-only titles for uncached links.
  const relatedItems = useMemo(() => {
    if (relatedLinks.length === 0) return [];

    const results: RelatedItem[] = [];
    const topicsMap = new Map((topics ?? []).filter(topic => topic.user_id === userId).map((topic) => [topic.id, topic.name]));

    // Index current records once rather than scanning each library for every link.
    const notesMap = ownerRows(notes, userId);
    const papersMap = ownerRows(papers, userId);
    const ideasMap = ownerRows(ideas, userId);

    for (const link of relatedLinks) {
      let title = "";
      let updated_at = "";

      if (link.type === "note") {
        const fullItem = notesMap.get(link.id);
        if (fullItem) {
          title =
            fullItem.title || deriveTitleFromMarkdown(fullItem.markdown_body);
          updated_at = fullItem.updated_at;
        }
      } else if (link.type === "paper") {
        const fullItem = papersMap.get(link.id);
        if (fullItem) {
          title = fullItem.title;
          updated_at = fullItem.updated_at;
        }
      } else if (link.type === "idea") {
        const fullItem = ideasMap.get(link.id);
        if (fullItem) {
          title = fullItem.title;
          updated_at = fullItem.updated_at;
        }
      }

      // Metadata is a display-only fallback; opening still uses the existing
      // owner-scoped record resolver. A newer cached row remains authoritative.
      if (!title) {
        const fallback = current.titles.get(`${link.type}-${link.id}`);
        if (fallback) ({ title, updated_at } = fallback);
      }
      if (title) {
        results.push({
          id: link.id,
          title,
          type: link.type,
          sharedTopics: link.topicIds.length,
          topics: link.topicIds
            .flatMap((id) => {
              const name = topicsMap.get(id);
              return name ? [{ id, name }] : [];
            })
            .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)),
          updated_at,
        });
      }
    }

    // Sort by number of shared topics (desc), then by update time (desc)
    return results.sort((a, b) => {
      if (b.sharedTopics !== a.sharedTopics) {
        return b.sharedTopics - a.sharedTopics;
      }
      // ⚡ PERFORMANCE OPTIMIZATION: String comparison for ISO dates
      if (b.updated_at > a.updated_at) return 1;
      if (b.updated_at < a.updated_at) return -1;
      return 0;
    });
  }, [relatedLinks, notes, papers, ideas, topics, userId, current.titles]);

  return {
    relatedItems,
    loading,
    /** True when the connection lookup failed outright; nothing can be shown for this record. */
    error: current.failed,
    /** Types that could not be read while the rest loaded (a partial result). */
    unavailableTypes: current.unavailableTypes,
    refresh: () => fetchRelatedLinks(),
  };
}
