import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { supabase } from "../lib/supabase";
import type { FeedSource } from "../types/database";
import { useFeedSourceMaintenance } from "./useFeedSourceMaintenance";
import { logger } from "../utils/logger";
import {
  FEED_SOURCE_KINDS,
  nameTaken,
  validateDraft,
  type FeedSourceDraft,
  type FeedSourceKind,
} from "../utils/feedSourceDraft";

export { FEED_SOURCE_KINDS, type FeedSourceDraft, type FeedSourceKind };

/** Each toggle/remove carries its own busy token, independent of a connection probe. */
function useSourceMutationBusy(userId: string | undefined, maintenanceBusyId: string | null) {
  const [mutationBusyIds, setMutationBusyIds] = useState<string[]>([]);
  const mutations = useRef(new Map<string, symbol>());
  const mutationOwner = useRef(userId);

  useLayoutEffect(() => {
    if (mutationOwner.current !== userId) {
      mutationOwner.current = userId;
      mutations.current.clear();
      setMutationBusyIds([]);
    }
  }, [userId]);

  const beginMutation = useCallback((id: string) => {
    if (!userId || mutationOwner.current !== userId || mutations.current.has(id)
      || maintenanceBusyId === id) return null;
    const token = Symbol(id);
    mutations.current.set(id, token);
    setMutationBusyIds([...mutations.current.keys()]);
    return token;
  }, [userId, maintenanceBusyId]);

  const ownsMutation = useCallback((id: string, token: symbol) =>
    mutations.current.get(id) === token, []);

  const finishMutation = useCallback((id: string, token: symbol) => {
    if (!ownsMutation(id, token)) return;
    mutations.current.delete(id);
    setMutationBusyIds([...mutations.current.keys()]);
  }, [ownsMutation]);
  useLayoutEffect(() => () => { mutations.current.clear(); }, []);
  return { mutationBusyIds, beginMutation, ownsMutation, finishMutation };
}

/**
 * Feed source list/add/remove/disable. Sources are metadata only (alpha):
 * no automatic ingest runs — triage stays manual and promotion is the only
 * write path into papers/tasks/notes.
 */
export function useFeedSources(userId: string | undefined) {
  const [sources, setSources] = useState<FeedSource[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [maintenanceBusyId, setMaintenanceBusyId] = useState<string | null>(null);
  const { mutationBusyIds, beginMutation, ownsMutation, finishMutation } =
    useSourceMutationBusy(userId, maintenanceBusyId);

  const fetchSources = useCallback(async () => {
    if (!userId) {
      setSources([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const { data, error: fetchError } = await supabase
        .from("feed_sources")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false });
      if (fetchError) {
        logger.error("Failed to fetch feed sources", fetchError);
        setError("Couldn't load feed sources. Retry?");
        return;
      }
      setSources((data ?? []) as FeedSource[]);
    } catch (fetchError) {
      logger.error("Failed to fetch feed sources", fetchError);
      setError("Couldn't load feed sources. Retry?");
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void fetchSources();
  }, [fetchSources]);

  const addSource = useCallback(
    async (draft: FeedSourceDraft) => {
      if (!userId) {
        toast.error("You must be logged in to add feed sources");
        return null;
      }
      const validationError = validateDraft(draft);
      if (validationError) {
        toast.error(validationError);
        return null;
      }
      if (nameTaken(sources, draft.name)) {
        toast.error("A source with this name already exists.");
        return null;
      }
      const { data, error: insertError } = await supabase
        .from("feed_sources")
        .insert({
          user_id: userId,
          name: draft.name.trim(),
          kind: draft.kind,
          config: draft.url?.trim() ? { url: draft.url.trim() } : {},
          enabled: true,
        })
        .select("*")
        .single();
      if (insertError || !data) {
        logger.error("Failed to add feed source", insertError);
        toast.error("Couldn't add feed source. Retry?");
        return null;
      }
      setSources((prev) => [data as FeedSource, ...prev]);
      toast.success(`Source "${draft.name.trim()}" added`);
      return data as FeedSource;
    },
    [sources, userId],
  );

  const removeSource = useCallback(
    async (sourceId: string) => {
      if (!userId) {
        toast.error("You must be logged in to remove feed sources");
        return false;
      }
      const source = sources.find((item) => item.id === sourceId);
      const confirmed =
        typeof window === "undefined" ||
        window.confirm(
          `Remove source "${source?.name ?? sourceId}"? Items already added are kept.`,
        );
      if (!confirmed) return false;
      if (!source || source.user_id !== userId) return false;
      const token = beginMutation(sourceId);
      if (!token) return false;
      const index = sources.indexOf(source);
      setSources((prev) => prev.filter((item) => item.id !== sourceId));
      try {
        const { error: deleteError } = await supabase
          .from("feed_sources")
          .delete()
          .eq("id", sourceId)
          .eq("user_id", userId);
        if (!ownsMutation(sourceId, token)) return false;
        if (deleteError) throw deleteError;
        toast.success("Feed source removed");
        return true;
      } catch (deleteError) {
        if (!ownsMutation(sourceId, token)) return false;
        logger.error("Failed to remove feed source", deleteError);
        // Roll back only this removed row, not another row's newer check.
        setSources((prev) => prev.some((item) => item.id === sourceId) ? prev :
          [...prev.slice(0, index), source, ...prev.slice(index)]);
        toast.error("Couldn't remove feed source. Retry?");
        return false;
      } finally {
        finishMutation(sourceId, token);
      }
    },
    [beginMutation, finishMutation, ownsMutation, sources, userId],
  );

  const setSourceEnabled = useCallback(
    async (sourceId: string, enabled: boolean) => {
      if (!userId) {
        toast.error("You must be logged in to update feed sources");
        return false;
      }
      const source = sources.find((item) => item.id === sourceId);
      if (!source || source.user_id !== userId) return false;
      const token = beginMutation(sourceId);
      if (!token) return false;
      const optimistic = { ...source, enabled, updated_at: new Date().toISOString() };
      setSources((prev) => prev.map((item) => item.id === sourceId ? optimistic : item));
      try {
        const { data, error: updateError } = await supabase
          .from("feed_sources")
          .update({ enabled })
          .eq("id", sourceId)
          .eq("user_id", userId)
          .select("*")
          .single();
        if (!ownsMutation(sourceId, token)) return false;
        if (updateError || !data) throw updateError ?? new Error("Missing source");
        setSources((prev) => prev.map((item) => item === optimistic ? (data as FeedSource) : item));
        return true;
      } catch (updateError) {
        if (!ownsMutation(sourceId, token)) return false;
        logger.error("Failed to update feed source", updateError);
        setSources((prev) => prev.map((item) => item === optimistic ? source : item));
        toast.error("Couldn't update feed source. Retry?");
        return false;
      } finally {
        finishMutation(sourceId, token);
      }
    },
    [beginMutation, finishMutation, ownsMutation, sources, userId],
  );

  const { updateSource, checkSource } = useFeedSourceMaintenance(
    userId,
    sources,
    setSources,
    setMaintenanceBusyId,
  );

  // Separate row ownership keeps Check A busy while a different row mutates.
  const busyIds = maintenanceBusyId ? [maintenanceBusyId, ...mutationBusyIds] : mutationBusyIds;

  return {
    sources,
    loading,
    error,
    busyId: busyIds[0] ?? null,
    busyIds,
    refreshSources: fetchSources,
    addSource,
    updateSource,
    checkSource,
    removeSource,
    setSourceEnabled,
  };
}
