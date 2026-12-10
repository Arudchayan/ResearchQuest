import { useEffect } from "react";
import { supabase } from "../lib/supabase";
import {
  cacheKeyForList,
  clearStaleKeys,
  markStaleKeys,
  readListCache,
  writeListCache,
} from "../lib/idbCache";
import { listWithGatewayFallback, selectLibraryRows } from "../lib/apiGateway";
import { useLibraryStore } from "../store/libraryStore";
import { useShellStore } from "../store/shellStore";
import { sortByUpdatedAt } from "../utils/sort";
import { dedupeById, preferNewerByUpdatedAt } from "../utils/collections";
import { todayKey } from "../utils/time";
import { extractFunctionErrorMessage } from "../utils/errors";
import type { Note, Paper, Idea } from "../types/database";

const LIBRARY_RESOURCES = ["notes", "papers", "ideas"] as const;
type LibraryResource = (typeof LIBRARY_RESOURCES)[number];

/** Owns the library lists, their realtime subscriptions, and today's aggregates. */
export function useDataSync(userId: string | undefined) {
  useEffect(() => {
    const {
      setNotes,
      setPapers,
      setIdeas,
      setNotesLoading,
      setPapersLoading,
      setIdeasLoading,
      setSelectedPaper,
      setSelectedIdea,
    } = useLibraryStore.getState();
    const {
      setDataSyncError,
      clearDataSyncError,
      clearDataSyncErrors,
      setFocusSessionSecondsToday,
      setXpToday,
    } = useShellStore.getState();
    let closed = false;
    setFocusSessionSecondsToday(0);

    if (!userId) {
      setNotes([]);
      setPapers([]);
      setIdeas([]);
      setNotesLoading(false);
      setPapersLoading(false);
      setIdeasLoading(false);
      clearDataSyncErrors();
      return;
    }

    const startList = <T extends { id: string }>(
      table: LibraryResource,
      opts: {
        setItems: (items: T[]) => void;
        setLoading: (loading: boolean) => void;
        transform?: (items: T[]) => T[];
        syncSelected?: {
          getSelected: () => { id: string } | null;
          setSelected: (item: T | null) => void;
        };
      },
    ) => {
      const cacheKey = cacheKeyForList(table, userId);
      const transform = opts.transform ?? ((items: T[]) => items);
      let version = 0;

      return async (restoreCache = false) => {
        const request = ++version;
        const isCurrent = () => !closed && request === version;
        opts.setLoading(true);
        try {
          // Retry keeps the current list, which can have newer realtime changes.
          if (restoreCache) {
            try {
              const cached = await readListCache<T>(cacheKey);
              if (!isCurrent()) return;
              if (cached) {
                opts.setItems(transform(cached.data));
                if (cached.stale) markStaleKeys(cacheKey);
                else clearStaleKeys(cacheKey);
              }
            } catch {
              // A bad cached snapshot must not prevent a fresh read.
            }
          }

          const { data: rows } = await listWithGatewayFallback<T>(
            table,
            { limit: 100 },
            async () => {
              const { data, error } = await selectLibraryRows(table, userId);
              if (error) throw error;
              return (data ?? []) as T[];
            },
          );
          if (!isCurrent()) return;

          const items = transform(rows);
          opts.setItems(items);
          const current = opts.syncSelected?.getSelected();
          if (current) {
            const fresh = items.find((item) => item.id === current.id);
            if (fresh) opts.syncSelected?.setSelected(fresh);
          }
          clearDataSyncError(table);
          clearStaleKeys(cacheKey);
          void writeListCache(cacheKey, rows);
        } catch (error) {
          if (isCurrent()) {
            setDataSyncError(
              table,
              extractFunctionErrorMessage(error, `Failed to load ${table}.`),
            );
          }
        } finally {
          if (isCurrent()) opts.setLoading(false);
        }
      };
    };

    const paperSelection = {
      getSelected: () => useLibraryStore.getState().selectedPaper,
      setSelected: setSelectedPaper,
    };
    const ideaSelection = {
      getSelected: () => useLibraryStore.getState().selectedIdea,
      setSelected: setSelectedIdea,
    };
    const fetchLists = {
      notes: startList<Note>("notes", {
        setItems: setNotes,
        setLoading: setNotesLoading,
        transform: (rows) =>
          sortByUpdatedAt(preferNewerByUpdatedAt(rows, useLibraryStore.getState().notes)),
      }),
      papers: startList<Paper>("papers", {
        setItems: setPapers,
        setLoading: setPapersLoading,
        transform: sortByUpdatedAt,
        syncSelected: paperSelection,
      }),
      ideas: startList<Idea>("ideas", {
        setItems: setIdeas,
        setLoading: setIdeasLoading,
        syncSelected: ideaSelection,
      }),
    };

    let focusReadVersion = 0;
    const fetchFocusSessionsToday = async () => {
      const version = ++focusReadVersion;
      const startOfDay = new Date();
      const day = todayKey(startOfDay);
      startOfDay.setHours(0, 0, 0, 0);
      const { data, error } = await supabase
        .from("focus_sessions")
        .select("duration_seconds")
        .eq("user_id", userId)
        .gte("completed_at", startOfDay.toISOString());

      if (closed || error || version !== focusReadVersion || day !== todayKey()) return;

      const total = (data ?? []).reduce(
        (sum, row) => sum + (Number(row.duration_seconds) || 0),
        0,
      );
      setFocusSessionSecondsToday(total);
    };

    const refreshRecordedFocusSession = (event: Event) => {
      if (event instanceof CustomEvent && event.detail === userId) {
        void fetchFocusSessionsToday();
      }
    };
    document.addEventListener("focus-session-recorded", refreshRecordedFocusSession);

    const fetchTodayXP = async () => {
      const { data, error } = await supabase
        .from("daily_logs")
        .select("xp_earned")
        .eq("user_id", userId)
        .eq("date", todayKey())
        .maybeSingle();

      if (!closed && !error) {
        setXpToday(data?.xp_earned ?? 0);
      }
    };

    // Trailing debounce for fire-and-forget realtime refetches: burst
    // INSERT/* events collapse into one fetch per 500ms window.
    // Pending timers are tracked so unmount clears them.
    const pendingDebounceTimers = new Set<ReturnType<typeof setTimeout>>();
    const debounceRealtimeRefetch = (fetch: () => Promise<void>) => {
      let timer: ReturnType<typeof setTimeout> | null = null;
      return () => {
        if (closed) return;
        if (timer !== null) {
          clearTimeout(timer);
          pendingDebounceTimers.delete(timer);
        }
        timer = setTimeout(() => {
          if (timer !== null) pendingDebounceTimers.delete(timer);
          timer = null;
          void fetch();
        }, 500);
        pendingDebounceTimers.add(timer);
      };
    };
    for (const resource of LIBRARY_RESOURCES) {
      void fetchLists[resource](true);
    }
    void fetchFocusSessionsToday();
    void fetchTodayXP();

    const subscribeList = <T extends { id: string; updated_at: string }>(
      table: LibraryResource,
      getItems: () => T[],
      setItems: (items: T[]) => void,
      selection?: { getSelected: () => T | null; setSelected: (item: T | null) => void },
    ) =>
      supabase
        .channel(`${table}_realtime_sync_${userId}`)
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table,
            filter: `user_id=eq.${userId}`,
          },
          (payload) => {
            if (closed) return;
            const items = getItems();
            if (payload.eventType === "DELETE") {
              const id = payload.old["id"];
              if (typeof id !== "string") return;
              setItems(items.filter((item) => item.id !== id));
              if (selection?.getSelected()?.id === id) selection.setSelected(null);
              return;
            }
            const row = payload.new as T;
            if (payload.eventType === "INSERT") {
              if (table === "ideas" && items.some((item) => item.id === row.id)) return;
              const next = dedupeById([row, ...items]);
              setItems(table === "papers" ? sortByUpdatedAt(next) : next);
            } else {
              const next = table === "ideas"
                ? items.map((item) => item.id === row.id ? row : item)
                : sortByUpdatedAt([row, ...items.filter((item) => item.id !== row.id)]);
              setItems(next);
            }
            if (selection?.getSelected()?.id === row.id) {
              selection.setSelected(row);
            }
          },
        )
        .subscribe();

    const channels = [
      // Keep the selected note as-is: its editor can have an unsaved draft.
      subscribeList("notes", () => useLibraryStore.getState().notes, setNotes),
      subscribeList("papers", () => useLibraryStore.getState().papers, setPapers, paperSelection),
      subscribeList("ideas", () => useLibraryStore.getState().ideas, setIdeas, ideaSelection),
    ];

    const focusSessionsSub = supabase
      .channel(`focus_sessions_sync_${userId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "focus_sessions",
          filter: `user_id=eq.${userId}`,
        },
        debounceRealtimeRefetch(fetchFocusSessionsToday),
      )
      .subscribe();
    channels.push(focusSessionsSub);

    const dailyLogsSub = supabase
      .channel(`daily_logs_sync_${userId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "daily_logs",
          filter: `user_id=eq.${userId}`,
        },
        debounceRealtimeRefetch(fetchTodayXP),
      )
      .subscribe();
    channels.push(dailyLogsSub);

    const retryUnsub = useShellStore.subscribe((state, prevState) => {
      for (const resource of LIBRARY_RESOURCES) {
        if (state.dataSyncRetryCounters[resource] !== prevState.dataSyncRetryCounters[resource]) {
          void fetchLists[resource]();
        }
      }
    });

    return () => {
      closed = true;
      document.removeEventListener("focus-session-recorded", refreshRecordedFocusSession);
      retryUnsub();
      pendingDebounceTimers.forEach((timer) => clearTimeout(timer));
      pendingDebounceTimers.clear();
      channels.forEach((sub) => sub.unsubscribe());
    };
  }, [userId]);
}
