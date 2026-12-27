import { useEffect, useRef } from "react";
import { supabase } from "../lib/supabase";
import {
  cacheKeyForList,
  clearStaleKeys,
  isDeletedAccount,
  isKnownDeletedAccount,
  subscribeDeletedAccounts,
  DELETION_STORAGE_PREFIX,
} from "../lib/idbCache";
import { createLibraryList, type LibraryRow } from "../lib/libraryList";
import { readOpenTasks } from "../lib/libraryQueries";
import { afterGap, GAP_AWARE_CHANNEL } from "../lib/realtimeGap";
import { useLibraryPagingStore } from "../store/libraryPagingStore";
import { useLibraryStore } from "../store/libraryStore";
import { useShellStore } from "../store/shellStore";
import { useTasksStore } from "../store/tasksStore";
import { activityBounds } from "../utils/activity";
import { useActivityStore } from "../store/activityStore";
import { sortTasksByDueDate } from "../utils/taskOrder";
import { todayKey } from "../utils/time";
import type { Note, Paper, Idea, Task } from "../types/database";

const LIBRARY_RESOURCES = ["notes", "papers", "ideas", "tasks"] as const;
type LibraryResource = (typeof LIBRARY_RESOURCES)[number];

/** Whose reads the shell's sync status describes; outlives a signed-out unmount. */
let statusOwner: string | undefined;

/** Owns the library lists, their realtime subscriptions, and today's aggregates. */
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
      clearDataSyncErrors,
      setFocusSessionSecondsToday,
      setXpToday,
    } = useShellStore.getState();
    let closed = false;
    setFocusSessionSecondsToday(0);

    const { resetPages } = useLibraryPagingStore.getState();
    resetPages();
    const changedOwner = previousOwner.current !== undefined && previousOwner.current !== userId;
    previousOwner.current = userId;
    const clearWorkspace = () => {
      useLibraryStore.setState({
        notes: [], papers: [], ideas: [],
        selectedNote: null, selectedPaper: null, selectedIdea: null,
        notesLoading: false, papersLoading: false, ideasLoading: false,
      });
      useTasksStore.setState({ tasks: [], selectedTask: null, tasksLoading: false });
      setFocusSessionSecondsToday(0);
      setXpToday(0);
      clearDataSyncErrors();
      useActivityStore.setState({ snapshot: null });
    };
    // Another account's successful reads must not count as this one's snapshot.
    if (statusOwner !== userId) clearDataSyncErrors();
    statusOwner = userId;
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
    const library = useLibraryStore.getState;
    const tasks = useTasksStore.getState;
    const lists = {
      notes: createLibraryList<Note>({
        table: "notes", ownerId, isActive,
        getItems: () => library().notes,
        setItems: setNotes,
        setLoading: setNotesLoading,
        // Keep the selected note as-is: its editor can have an unsaved draft.
        getSelected: () => library().selectedNote,
      }),
      papers: createLibraryList<Paper>({
        table: "papers", ownerId, isActive,
        getItems: () => library().papers,
        setItems: setPapers,
        setLoading: setPapersLoading,
        getSelected: () => library().selectedPaper,
        setSelected: setSelectedPaper,
      }),
      ideas: createLibraryList<Idea>({
        table: "ideas", ownerId, isActive,
        getItems: () => library().ideas,
        setItems: setIdeas,
        setLoading: setIdeasLoading,
        getSelected: () => library().selectedIdea,
        setSelected: setSelectedIdea,
      }),
      tasks: createLibraryList<Task>({
        table: "tasks", ownerId, isActive,
        getItems: () => tasks().tasks,
        setItems: (rows) => tasks().setTasks(sortTasksByDueDate(rows)),
        setLoading: tasks().setTasksLoading,
        getSelected: () => tasks().selectedTask,
        setSelected: tasks().setSelectedTask,
        // Every open task counts towards what is due, so only completed ones are paged.
        whole: { read: () => readOpenTasks(ownerId), includes: (task) => !task.completed },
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
    let activityInFlightDay: string | undefined;
    const fetchActivity = async () => {
      if (!isActive()) return;
      const request = ++activityVersion;
      const date = new Date();
      const { first, last } = activityBounds(date);
      activityInFlightDay = last;
      const dayChanged = activityDay !== last;
      if (dayChanged) {
        activityDay = last;
        setXpToday(0);
      }
      const { snapshot: previous } = useActivityStore.getState();
      const retained = previous?.status === "ready" && previous.owner === userId ? previous : null;
      // Keep the last successful calendar and its focused cells mounted
      // until the new day's read settles. Today's XP still resets above.
      if (retained && (dayChanged || retained.refreshFailed)) {
        useActivityStore.setState({ snapshot: { ...retained, refreshing: true, refreshFailed: false } });
      } else if (dayChanged) {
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
        if (snapshot?.status === "ready" && snapshot.owner === userId) {
          useActivityStore.setState({ snapshot: { ...snapshot, refreshing: false, refreshFailed: true } });
        } else {
          useActivityStore.setState({ snapshot: { owner: userId, status: "error", date } });
        }
      } finally {
        // An older request must not release the newer day's retry guard.
        if (request === activityVersion) activityInFlightDay = undefined;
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
      const day = todayKey(now);
      // Visibility and focus often arrive together. Share the current day's
      // read, but never delay a new local day behind an older pending read.
      if (activityInFlightDay !== day && (activityDay !== day || snapshot?.status === "error" ||
        (snapshot?.status === "ready" && snapshot.refreshFailed))) {
        void fetchActivity();
      }
    };
    const onActivityVisible = () => {
      if (document.visibilityState === "visible") scheduleActivityDay();
    };
    window.addEventListener("focus", scheduleActivityDay);
    document.addEventListener("visibilitychange", onActivityVisible);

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
      void lists[resource].refresh("initial");
    }
    void fetchFocusSessionsToday();
    scheduleActivityDay();

    const subscribeList = <T extends LibraryRow>(
      table: LibraryResource,
      list: ReturnType<typeof createLibraryList<T>>,
    ) =>
      supabase
        .channel(`${table}_realtime_sync_${userId}`, GAP_AWARE_CHANNEL)
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table,
            filter: `user_id=eq.${userId}`,
          },
          (payload) => {
            if (payload.eventType === "DELETE") {
              const id = payload.old["id"];
              if (typeof id === "string") list.remove(id);
            } else {
              list.receive(payload.new as T, payload.eventType === "INSERT");
            }
          },
        )
        .subscribe(afterGap(debounceRealtimeRefetch(() => list.refresh("recover"))));

    const channels = [
      subscribeList("notes", lists.notes),
      subscribeList("papers", lists.papers),
      subscribeList("ideas", lists.ideas),
      subscribeList("tasks", lists.tasks),
    ];

    const refetchFocus = debounceRealtimeRefetch(fetchFocusSessionsToday);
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
        refetchFocus,
      )
      .subscribe(afterGap(refetchFocus));
    channels.push(focusSessionsSub);

    const refetchActivity = debounceRealtimeRefetch(fetchActivity);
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
        refetchActivity,
      )
      .subscribe(afterGap(refetchActivity));
    channels.push(dailyLogsSub);

    const retryUnsub = useShellStore.subscribe((state, prevState) => {
      for (const resource of LIBRARY_RESOURCES) {
        if (state.dataSyncRetryCounters[resource] !== prevState.dataSyncRetryCounters[resource]) {
          void lists[resource].refresh(state.dataSyncStatus[resource]?.verifyAll ? "recover" : "retry");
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
      document.removeEventListener("visibilitychange", onActivityVisible);
      document.removeEventListener("focus-session-recorded", refreshRecordedFocusSession);
      resetPages();
      retryUnsub();
      pendingDebounceTimers.forEach((timer) => clearTimeout(timer));
      pendingDebounceTimers.clear();
      channels.forEach((sub) => sub.unsubscribe());
    };
  }, [userId]);
}
