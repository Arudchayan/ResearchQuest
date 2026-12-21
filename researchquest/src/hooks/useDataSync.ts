import { useEffect, useRef } from "react";
import { supabase } from "../lib/supabase";
import {
  cacheKeyForList,
  clearStaleKeys,
  isDeletedAccount,
  isKnownDeletedAccount,
  markStaleKeys,
  readListCache,
  subscribeDeletedAccounts,
  DELETION_STORAGE_PREFIX,
  writeListCache,
} from "../lib/idbCache";
import { compareNewestLibraryRows, continuationAfterPage, mergeLibraryPage, type LibraryContinuation } from "../lib/libraryContinuation";
import { useLibraryPagingStore } from "../store/libraryPagingStore";
import { GATEWAY_DEFAULT_LIMIT, listWithGatewayFallback, selectLibraryRows } from "../lib/apiGateway";
import { useLibraryStore } from "../store/libraryStore";
import { useShellStore } from "../store/shellStore";
import { sortByUpdatedAt } from "../utils/sort";
import { dedupeById, preferNewerByUpdatedAt } from "../utils/collections";
import { activityBounds } from "../utils/activity";
import { useActivityStore } from "../store/activityStore";
import { todayKey } from "../utils/time";
import { extractFunctionErrorMessage } from "../utils/errors";
import type { Note, Paper, Idea } from "../types/database";

const LIBRARY_RESOURCES = ["notes", "papers", "ideas"] as const;
type LibraryResource = (typeof LIBRARY_RESOURCES)[number];

/** Owns the library lists, their realtime subscriptions, and today's aggregates. */
/**
 * The gateway lists a fixed set of columns. Notes are read directly so every
 * column, including archived_at, reaches the client even when the gateway or
 * the database is a version behind.
 */
function readFirstPage<T>(table: LibraryResource, limit: number, direct: () => Promise<T[]>): Promise<{ data: T[] }> {
  if (table === "notes") return direct().then((data) => ({ data }));
  return listWithGatewayFallback<T>(table, { limit }, direct);
}

export function useDataSync(userId: string | undefined) {
  const previousOwner = useRef<string | undefined>(undefined);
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

    const { setPage, resetPages } = useLibraryPagingStore.getState();
    const inFlightDeletes: Partial<Record<LibraryResource, Set<string>>> = {};
    resetPages();
    const changedOwner = previousOwner.current !== undefined && previousOwner.current !== userId;
    previousOwner.current = userId;
    const clearWorkspace = () => {
      useLibraryStore.setState({
        notes: [], papers: [], ideas: [],
        selectedNote: null, selectedPaper: null, selectedIdea: null,
        notesLoading: false, papersLoading: false, ideasLoading: false,
      });
      setFocusSessionSecondsToday(0);
      setXpToday(0);
      clearDataSyncErrors();
      useActivityStore.setState({ snapshot: null });
    };
    if (!userId || changedOwner || isKnownDeletedAccount(userId)) clearWorkspace();
    if (!userId || isKnownDeletedAccount(userId)) return;
    useActivityStore.setState({ snapshot: null });
    const isActive = () => !closed && !isKnownDeletedAccount(userId);
    const unsubscribeDeletion = subscribeDeletedAccounts((deletedId) => {
      if (!closed && deletedId === userId) {
        clearWorkspace();
        resetPages();
        LIBRARY_RESOURCES.forEach((table) => clearStaleKeys(cacheKeyForList(table, userId)));
      }
    });

    // BroadcastChannel is best-effort. Recheck only the current owner when
    // a sibling writes a deletion marker, or when a suspended tab resumes.
    const recheckDeletion = () => { if (!closed) void isDeletedAccount(userId); };
    const onStorage = (event: StorageEvent) => {
      if (event.newValue === "1" && event.key?.startsWith(DELETION_STORAGE_PREFIX)) recheckDeletion();
    };
    const onVisible = () => { if (document.visibilityState === "visible") recheckDeletion(); };
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", recheckDeletion);
    document.addEventListener("visibilitychange", onVisible);
    recheckDeletion();

    const ownerId = userId;
    const cursors: Partial<Record<LibraryResource, LibraryContinuation | null>> = {};
    const ideaEvents: { current?: Map<string, Idea> } = {};
    const startList = <T extends LibraryContinuation & { user_id: string }>(
      table: LibraryResource,
      opts: {
        firstPageEvents?: { current?: Map<string, T> };
        getItems: () => T[];
        getSelectedId: () => string | undefined;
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
      const pageSize = GATEWAY_DEFAULT_LIMIT;
      let version = 0;
      let olderPagesLoaded = false;

      async function directPage(after?: LibraryContinuation): Promise<T[]> {
        const { data, error } = await selectLibraryRows(table, ownerId, { limit: pageSize, after });
        if (error) throw error;
        return (data ?? []) as T[];
      }

      function publishOlder(loading = false, error: string | null = null) {
        const next = cursors[table];
        setPage(table, next || olderPagesLoaded ? { loadOlder, loading, error, done: !next } : undefined);
      }

      async function loadOlder() {
        const next = cursors[table];
        if (!isActive() || !next || inFlightDeletes[table]) return;
        const request = version;
        const isCurrent = () => isActive() && request === version;
        const deletes = new Set<string>();
        inFlightDeletes[table] = deletes;
        const displayedAtStart = new Set(opts.getItems().map(row => row.id));
        publishOlder(true);
        try {
          const rows = await directPage(next);
          if (!isCurrent()) return;
          const deleted = await isDeletedAccount(ownerId);
          if (deleted || !isCurrent()) return;
          cursors[table] = continuationAfterPage(rows, pageSize);
          olderPagesLoaded = true;
          const current = opts.getItems();
          // A local delete can reach the store before its realtime notification.
          for (const row of current) displayedAtStart.delete(row.id);
          const available = rows.filter(row => !deletes.has(row.id) && !displayedAtStart.has(row.id));
          opts.setItems(mergeLibraryPage(current, available));
          publishOlder();
        } catch (error) {
          if (isCurrent()) publishOlder(false, extractFunctionErrorMessage(error, `Failed to load older ${table}.`));
        } finally {
          if (inFlightDeletes[table] === deletes) delete inFlightDeletes[table];
        }
      }

      return async (restoreCache = false) => {
        if (!isActive()) return;
        const request = ++version;
        const isCurrent = () => isActive() && request === version;
        const deletes = new Set<string>();
        inFlightDeletes[table] = deletes;
        const events = opts.firstPageEvents ? new Map<string, T>() : undefined;
        if (opts.firstPageEvents) opts.firstPageEvents.current = events;
        const previouslyLoaded = events && olderPagesLoaded ? new Set(opts.getItems().map(row => row.id)) : undefined;
        setPage(table);
        opts.setLoading(true);
        try {
          // Retry keeps the current list, which can have newer realtime changes.
          if (restoreCache) {
            try {
              const cached = await readListCache<T>(cacheKey);
              if (!isCurrent()) return;
              if (cached) {
                opts.setItems(transform(cached.data.filter(row => !deletes.has(row.id))));
                if (cached.stale) markStaleKeys(cacheKey);
                else clearStaleKeys(cacheKey);
              }
            } catch {
              // A bad cached snapshot must not prevent a fresh read.
            }
          }

          const { data: rows } = await readFirstPage<T>(table, pageSize, directPage);
          if (!isCurrent()) return;
          const deleted = await isDeletedAccount(ownerId);
          if (deleted || !isCurrent()) return;

          const next = continuationAfterPage(rows, pageSize);
          cursors[table] = next;
          const snapshot = rows.filter(row => !deletes.has(row.id));
          const firstById = new Map(rows.map(row => [row.id, row]));
          // Refresh snapshot members and admit unseen rows against the raw response cursor.
          const live = events && Array.from(events.values()).filter(row => {
            if (deletes.has(row.id)) return false;
            const boundary = firstById.get(row.id) ?? next;
            return !boundary || compareNewestLibraryRows(row, boundary) <= 0;
          });
          const available = live?.length ? mergeLibraryPage(live, snapshot) : snapshot;
          const chosenId = opts.getSelectedId();
          const retained = opts.getItems().filter(row => row.user_id === ownerId &&
            !deletes.has(row.id) && !firstById.has(row.id) && (row.id === chosenId ||
              (olderPagesLoaded && next && compareNewestLibraryRows(row, next) > 0 &&
                (!events?.has(row.id) || previouslyLoaded?.has(row.id)))));
          const items = mergeLibraryPage(transform(available), retained);
          opts.setItems(items);
          const current = opts.syncSelected?.getSelected();
          if (current) {
            const fresh = items.find((item) => item.id === current.id);
            if (fresh) opts.syncSelected?.setSelected(fresh);
          }
          clearDataSyncError(table);
          clearStaleKeys(cacheKey);
          void writeListCache(cacheKey, available.slice(0, pageSize));
        } catch (error) {
          if (isCurrent()) {
            setDataSyncError(
              table,
              extractFunctionErrorMessage(error, `Failed to load ${table}.`),
            );
          }
        } finally {
          if (inFlightDeletes[table] === deletes) delete inFlightDeletes[table];
          if (opts.firstPageEvents?.current === events && opts.firstPageEvents) delete opts.firstPageEvents.current;
          if (isCurrent()) {
            publishOlder();
            opts.setLoading(false);
          }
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
        getItems: () => useLibraryStore.getState().notes,
        getSelectedId: () => useLibraryStore.getState().selectedNote?.id,
        setItems: setNotes,
        setLoading: setNotesLoading,
        transform: (rows) =>
          sortByUpdatedAt(preferNewerByUpdatedAt(rows, useLibraryStore.getState().notes)),
      }),
      papers: startList<Paper>("papers", {
        getItems: () => useLibraryStore.getState().papers,
        getSelectedId: () => useLibraryStore.getState().selectedPaper?.id,
        setItems: setPapers,
        setLoading: setPapersLoading,
        transform: sortByUpdatedAt,
        syncSelected: paperSelection,
      }),
      ideas: startList<Idea>("ideas", {
        firstPageEvents: ideaEvents,
        getItems: () => useLibraryStore.getState().ideas,
        getSelectedId: () => useLibraryStore.getState().selectedIdea?.id,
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

      if (!isActive() || error || version !== focusReadVersion || day !== todayKey()) return;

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

    let activityVersion = 0;
    let activityDay: string | undefined;
    const fetchActivity = async () => {
      if (!isActive()) return;
      const request = ++activityVersion;
      const date = new Date();
      const { first, last } = activityBounds(date);
      if (activityDay !== last) {
        activityDay = last;
        setXpToday(0);
        useActivityStore.setState({ snapshot: { owner: userId, status: "loading", date } });
      }
      const current = () => isActive() && request === activityVersion && last === todayKey();
      try {
        const { data, error } = await supabase
          .from("daily_logs")
          .select("date,xp_earned")
          .eq("user_id", userId)
          .gte("date", first)
          .lte("date", last);
        if (!current() || await isDeletedAccount(ownerId) || !current()) return;
        if (error) throw error;
        const logs = data ?? [];
        setXpToday(logs.find((row) => row.date === last)?.xp_earned ?? 0);
        useActivityStore.setState({ snapshot: { owner: userId, status: "ready", date, logs } });
      } catch {
        if (!current()) return;
        const { snapshot } = useActivityStore.getState();
        if (snapshot?.status === "ready" && snapshot.owner === userId && todayKey(snapshot.date) === last) {
          useActivityStore.setState({ snapshot: { ...snapshot, refreshFailed: true } });
        } else {
          useActivityStore.setState({ snapshot: { owner: userId, status: "error", date } });
        }
      }
    };

    let midnightTimer: ReturnType<typeof setTimeout>;
    const scheduleActivityDay = () => {
      clearTimeout(midnightTimer);
      if (!isActive()) return;
      const now = new Date();
      const midnight = new Date(now);
      midnight.setHours(24, 0, 0, 0);
      midnightTimer = setTimeout(scheduleActivityDay, midnight.getTime() - now.getTime());
      const { snapshot } = useActivityStore.getState();
      if (activityDay !== todayKey(now) || snapshot?.status === "error" ||
        (snapshot?.status === "ready" && snapshot.refreshFailed)) {
        void fetchActivity();
      }
    };
    window.addEventListener("focus", scheduleActivityDay);

    // Trailing debounce for fire-and-forget realtime refetches: burst
    // INSERT/* events collapse into one fetch per 500ms window.
    // Pending timers are tracked so unmount clears them.
    const pendingDebounceTimers = new Set<ReturnType<typeof setTimeout>>();
    const debounceRealtimeRefetch = (fetch: () => Promise<void>) => {
      let timer: ReturnType<typeof setTimeout> | null = null;
      return () => {
        if (!isActive()) return;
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
    scheduleActivityDay();

    const subscribeList = <T extends { id: string; updated_at: string; user_id: string }>(
      table: LibraryResource,
      getItems: () => T[],
      setItems: (items: T[]) => void,
      selection?: { getSelected: () => T | null; setSelected: (item: T | null) => void },
      recordEvent?: (row: T) => void,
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
            if (!isActive()) return;
            const items = getItems();
            if (payload.eventType === "DELETE") {
              const id = payload.old["id"];
              if (typeof id !== "string") return;
              inFlightDeletes[table]?.add(id);
              if (table === "ideas") ideaEvents.current?.delete(id);
              setItems(items.filter((item) => item.id !== id));
              if (selection?.getSelected()?.id === id) selection.setSelected(null);
              return;
            }
            const row = payload.new as T;
            if (table === "ideas" && row.user_id !== ownerId) return;
            if (table === "ideas" && payload.eventType === "UPDATE") {
              const displayed = items.find(item => item.id === row.id);
              const selected = selection?.getSelected();
              if (displayed && compareNewestLibraryRows(row, displayed) > 0) return;
              if (selected?.id === row.id && compareNewestLibraryRows(row, selected) > 0) return;
            }
            recordEvent?.(row);
            if (payload.eventType === "INSERT") {
              inFlightDeletes[table]?.delete(row.id);
              if (table === "ideas" && items.some((item) => item.id === row.id)) return;
              const next = dedupeById([row, ...items]);
              setItems(table === "papers" ? sortByUpdatedAt(next) : next);
            } else if (table === "ideas") {
              const boundary = cursors.ideas;
              // Undefined precedes the first successful read. Null means all rows were fetched.
              const insideWindow = boundary === null ||
                (boundary !== undefined && compareNewestLibraryRows(row, boundary) <= 0);
              if (insideWindow || items.some(item => item.id === row.id)) {
                setItems(mergeLibraryPage([row], items));
              }
            } else {
              setItems(sortByUpdatedAt([row, ...items.filter(item => item.id !== row.id)]));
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
      subscribeList("ideas", () => useLibraryStore.getState().ideas, setIdeas, ideaSelection,
        row => {
          const events = ideaEvents.current;
          if (!events) return;
          const previous = events.get(row.id);
          if (!previous || compareNewestLibraryRows(row, previous) <= 0) events.set(row.id, row);
        }),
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
        debounceRealtimeRefetch(fetchActivity),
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
      unsubscribeDeletion();
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("focus", recheckDeletion);
      document.removeEventListener("visibilitychange", onVisible);
      clearTimeout(midnightTimer);
      window.removeEventListener("focus", scheduleActivityDay);
      document.removeEventListener("focus-session-recorded", refreshRecordedFocusSession);
      resetPages();
      retryUnsub();
      pendingDebounceTimers.forEach((timer) => clearTimeout(timer));
      pendingDebounceTimers.clear();
      channels.forEach((sub) => sub.unsubscribe());
    };
  }, [userId]);
}
