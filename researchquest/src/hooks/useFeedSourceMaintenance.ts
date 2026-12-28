import { useCallback, useLayoutEffect, useRef, type Dispatch, type SetStateAction } from "react";
import { toast } from "sonner";
import { supabase } from "../lib/supabase";
import type { FeedSource } from "../types/database";
import { logger } from "../utils/logger";
import {
  nameTaken,
  validateDraft,
  type FeedSourceDraft,
  type FeedSourceKind,
} from "../utils/feedSourceDraft";
import { checkFeedSourceConnection } from "../utils/feedSourceHealth";
import { feedSourceUrl } from "../utils/feedSources";

const sameRevision = (a: FeedSource, b: FeedSource) =>
  a.id === b.id && a.user_id === b.user_id && a.updated_at === b.updated_at
  && a.name === b.name && a.kind === b.kind && a.enabled === b.enabled
  && JSON.stringify(a.config) === JSON.stringify(b.config);

/**
 * Edit and connection-check an existing source record. Both write to the same
 * row id, so linked leads stay attached and a retry never creates a new source.
 */
export function useFeedSourceMaintenance(
  userId: string | undefined,
  sources: FeedSource[],
  setSources: Dispatch<SetStateAction<FeedSource[]>>,
  setBusyId: (id: string | null) => void,
) {
  // The panel exposes a single busy row. Serialize maintenance while a row
  // owns it, and fence a check as soon as its owner or source revision changes.
  type Operation = { owner: string; source: FeedSource; kind: "check" | "edit" };
  const latest = useRef({ owner: userId, sources });
  const pending = useRef<Operation | null>(null);

  useLayoutEffect(() => {
    latest.current = { owner: userId, sources };
    const op = pending.current;
    if (op && (op.owner !== userId || !sources.some((row) => sameRevision(row, op.source)))) {
      pending.current = null;
      setBusyId(null);
    }
  }, [userId, sources, setBusyId]);

  useLayoutEffect(() => () => { pending.current = null; }, []);

  const owns = useCallback((op: Operation) =>
    pending.current === op && latest.current.owner === op.owner
    && latest.current.sources.some((row) => sameRevision(row, op.source)), []);

  /** Persist the check only against the same revision that was probed.
   * The feed_sources UPDATE trigger advances updated_at on every row change,
   * including edits from another tab. A zero-row update cannot restore it.
   */
  const saveSourceChanges = useCallback(
    async (
      op: Operation,
      patch: { name?: string; kind?: FeedSourceKind; config?: FeedSource["config"] },
      failure: string,
    ) => {
      if (!owns(op)) return null;
      const query = supabase
        .from("feed_sources")
        .update(patch)
        .eq("id", op.source.id)
        .eq("user_id", op.owner);
      const guarded = op.kind === "check"
        ? (op.source.updated_at == null
          ? query.is("updated_at", null)
          : query.eq("updated_at", op.source.updated_at))
        : query;
      const { data, error: updateError } = await guarded.select("*").single();
      if (!owns(op)) return null;
      if (updateError || !data) {
        logger.error(failure, updateError);
        toast.error(`${failure}. Retry?`);
        return null;
      }
      setSources((prev) =>
        prev.map((item) => sameRevision(item, op.source) ? (data as FeedSource) : item),
      );
      return data as FeedSource;
    },
    [owns, setSources],
  );

  const begin = useCallback((source: FeedSource, kind: Operation["kind"]) => {
    if (!userId || source.user_id !== userId || latest.current.owner !== userId ||
      !latest.current.sources.some((row) => sameRevision(row, source))) return null;
    const active = pending.current;
    if (active && (kind === "check" || active.kind === "edit" || active.source.id !== source.id)) {
      if (active.source.id !== source.id) toast.info("Wait for the current source update to finish.");
      return null;
    }
    // An explicit edit of the checked source makes the older probe obsolete,
    // even before the edit's database response changes the visible row.
    const op: Operation = { owner: userId, source, kind };
    pending.current = op;
    setBusyId(source.id);
    return op;
  }, [userId, setBusyId]);

  const finish = useCallback((op: Operation) => {
    if (pending.current === op) {
      pending.current = null;
      setBusyId(null);
    }
  }, [setBusyId]);

  const updateSource = useCallback(
    async (sourceId: string, draft: FeedSourceDraft) => {
      const current = sources.find((item) => item.id === sourceId);
      if (!userId || !current) {
        toast.error("Feed source not found. Reload and try again.");
        return null;
      }
      const validationError = validateDraft(draft);
      if (validationError) {
        toast.error(validationError);
        return null;
      }
      if (nameTaken(sources, draft.name, sourceId)) {
        toast.error("A source with this name already exists.");
        return null;
      }
      const nextUrl = draft.url?.trim() ?? "";
      const previousUrl = feedSourceUrl(current.config) ?? "";
      const config: FeedSource["config"] = { ...current.config };
      const health = config.health;
      delete config.url;
      delete config.health;
      if (nextUrl) config.url = nextUrl;
      // A new address invalidates the old check; an unchanged one keeps it.
      if (nextUrl === previousUrl && health !== undefined) config.health = health;
      const op = begin(current, "edit");
      if (!op) return null;
      try {
        const saved = await saveSourceChanges(
          op,
          { name: draft.name.trim(), kind: draft.kind, config },
          "Couldn't update feed source",
        );
        if (saved) toast.success(`Source "${saved.name}" updated`);
        return saved;
      } catch (error) {
        if (owns(op)) {
          logger.error("Couldn't update feed source", error);
          toast.error("Couldn't update feed source. Retry?");
        }
        return null;
      } finally {
        finish(op);
      }
    },
    [begin, finish, owns, saveSourceChanges, sources, userId],
  );

  const checkSource = useCallback(
    async (sourceId: string) => {
      const current = sources.find((item) => item.id === sourceId);
      if (!userId || !current) return null;
      const op = begin(current, "check");
      if (!op) return null;
      try {
        const health = await checkFeedSourceConnection(feedSourceUrl(current.config));
        if (!owns(op)) return null;
        if (!health) {
          toast.info("Add a URL to this source before checking its connection.");
          return null;
        }
        const saved = await saveSourceChanges(
          op,
          { config: { ...current.config, health } },
          "Couldn't save the connection check",
        );
        return saved ? health : null;
      } catch (error) {
        if (owns(op)) {
          logger.error("Couldn't save the connection check", error);
          toast.error("Couldn't save the connection check. Retry?");
        }
        return null;
      } finally {
        finish(op);
      }
    },
    [begin, finish, owns, saveSourceChanges, sources, userId],
  );

  return { updateSource, checkSource };
}
