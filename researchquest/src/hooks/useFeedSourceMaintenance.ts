import { useCallback, type Dispatch, type SetStateAction } from "react";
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
  /** Persist `next` on an existing record: same id, so linked leads stay put. */
  const saveSourceChanges = useCallback(
    async (
      sourceId: string,
      patch: { name?: string; kind?: FeedSourceKind; config?: FeedSource["config"] },
      failure: string,
    ) => {
      if (!userId) return null;
      setBusyId(sourceId);
      try {
        const { data, error: updateError } = await supabase
          .from("feed_sources")
          .update(patch)
          .eq("id", sourceId)
          .eq("user_id", userId)
          .select("*")
          .single();
        if (updateError || !data) {
          logger.error(failure, updateError);
          toast.error(`${failure}. Retry?`);
          return null;
        }
        setSources((prev) =>
          prev.map((item) => (item.id === sourceId ? (data as FeedSource) : item)),
        );
        return data as FeedSource;
      } finally {
        setBusyId(null);
      }
    },
    [setBusyId, setSources, userId],
  );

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
      const saved = await saveSourceChanges(
        sourceId,
        { name: draft.name.trim(), kind: draft.kind, config },
        "Couldn't update feed source",
      );
      if (saved) toast.success(`Source "${saved.name}" updated`);
      return saved;
    },
    [saveSourceChanges, sources, userId],
  );

  const checkSource = useCallback(
    async (sourceId: string) => {
      const current = sources.find((item) => item.id === sourceId);
      if (!userId || !current) return null;
      const health = await checkFeedSourceConnection(feedSourceUrl(current.config));
      if (!health) {
        toast.info("Add a URL to this source before checking its connection.");
        return null;
      }
      const saved = await saveSourceChanges(
        sourceId,
        { config: { ...current.config, health } },
        "Couldn't save the connection check",
      );
      return saved ? health : null;
    },
    [saveSourceChanges, sources, userId],
  );

  return { updateSource, checkSource };
}
