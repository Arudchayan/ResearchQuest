/**
 * OWNERSHIP: tasks (sole owner)
 *
 * This hook is the exclusive realtime owner for the tasks table. It manages
 * all CRUD operations, the canonical Zustand task collection, optimistic
 * updates, and the Postgres realtime subscription for tasks.
 *
 * No other hook should subscribe to "tasks" for data ownership purposes.
 * Sidebar stats (right_sidebar_tasks) refresh deadline counts only.
 */
import { useEffect, useState, useCallback, useRef } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { XP_REWARDS } from "../utils/gamification";
import { toast } from "sonner";
import { parseDateInput, todayKey } from "../utils/time";
import { logger } from "../utils/logger";
import {
  cacheKeyForList,
  clearStaleKeys,
  markStaleKeys,
  readListCache,
  writeListCache,
} from "../lib/idbCache";
import {
  listWithGatewayFallback,
} from "../lib/apiGateway";
import { afterGap, GAP_AWARE_CHANNEL } from "../lib/realtimeGap";
import { preferNewerByUpdatedAt } from "../utils/collections";
import { useAppStore } from "../store/appStore";
import { hasSnapshot } from "../store/shellStore";
import { abortable, checkRows, isValidRow, RowContractError, waitWithinReadDeadline, withDeadline } from "../lib/boundedRead";
import { describeReadFailure } from "../lib/readFailure";
import { completionActionDay, useTodayPlanStore } from "../store/todayPlanStore";
import { useEntityCrud, awardXPAndNotify, type AppStoreState } from "./useEntityCrud";
import { validTaskSubtasks } from "../utils/taskSubtasks";
import { retryOnRateLimit } from "../lib/rateLimitRetry";
import type { Task } from "../types/database";

export type { Task } from "../types/database";

export interface UseTasksOptions {
  owner?: boolean;
}

const selectTasks = (state: AppStoreState) => state.tasks;
const selectSetTasks = (state: AppStoreState) => state.setTasks;
const selectTasksLoading = (state: AppStoreState) => state.tasksLoading;
const selectSelectedTask = (state: AppStoreState) => state.selectedTask;
const selectSetSelectedTask = (state: AppStoreState) => state.setSelectedTask;

function sortTasksByDueDate(taskList: Task[]): Task[] {
  return [...taskList].sort((a, b) => {
    const aDue = parseDateInput(a.due_date)?.getTime() ?? null;
    const bDue = parseDateInput(b.due_date)?.getTime() ?? null;
    if (aDue === null && bDue === null) {
      return a.created_at > b.created_at ? 1 : -1;
    }
    if (aDue === null) return 1;
    if (bDue === null) return -1;
    if (aDue === bDue) {
      return a.created_at > b.created_at ? 1 : -1;
    }
    return aDue - bDue;
  });
}

function applyTasksRealtimePayload(payload: {
  eventType: "INSERT" | "UPDATE" | "DELETE";
  new: Record<string, unknown>;
  old: Record<string, unknown>;
}) {
  const setTasks = useAppStore.getState().setTasks;
  const previousTasks = useAppStore.getState().tasks;

  if (payload.eventType !== "DELETE" && !isValidRow("tasks", payload.new)) return;

  if (payload.eventType === "INSERT") {
    const nextTask = payload.new as unknown as Task;
    const exists = previousTasks.some((task) => task.id === nextTask.id);
    if (exists) return;
    setTasks(sortTasksByDueDate([...previousTasks, nextTask]));
    return;
  }

  if (payload.eventType === "UPDATE") {
    const updatedTask = payload.new as unknown as Task;
    setTasks(
      sortTasksByDueDate(
        previousTasks.map((task) =>
          task.id === updatedTask.id ? updatedTask : task,
        ),
      ),
    );
    return;
  }

  if (payload.eventType === "DELETE") {
    const oldId = payload.old["id"];
    if (typeof oldId === "string") {
      setTasks(previousTasks.filter((task) => task.id !== oldId));
    }
  }
}

let tasksRealtimeChannel: RealtimeChannel | null = null;
let tasksRealtimeUserId: string | null = null;
let tasksRealtimeRefCount = 0;
let tasksRecoveryTimer: ReturnType<typeof setTimeout> | undefined;

/** A flapping connection is read back once. The owner hook does the read. */
function recoverTasks() {
  clearTimeout(tasksRecoveryTimer);
  tasksRecoveryTimer = setTimeout(() => useAppStore.getState().retryDataSync("tasks"), 500);
}

function dropTasksChannel() {
  clearTimeout(tasksRecoveryTimer);
  void tasksRealtimeChannel?.unsubscribe();
  tasksRealtimeChannel = null;
  tasksRealtimeUserId = null;
}

function acquireTasksRealtimeSubscription(userId: string) {
  if (
    tasksRealtimeChannel &&
    tasksRealtimeUserId &&
    tasksRealtimeUserId !== userId
  ) {
    dropTasksChannel();
    tasksRealtimeRefCount = 0;
  }

  tasksRealtimeRefCount += 1;

  if (tasksRealtimeChannel && tasksRealtimeUserId === userId) {
    return;
  }

  if (tasksRealtimeChannel) dropTasksChannel();

  tasksRealtimeUserId = userId;
  tasksRealtimeChannel = supabase
    .channel(`tasks_realtime_${userId}`, GAP_AWARE_CHANNEL)
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "tasks",
        filter: `user_id=eq.${userId}`,
      },
      (payload) => {
        applyTasksRealtimePayload(payload as {
          eventType: "INSERT" | "UPDATE" | "DELETE";
          new: Record<string, unknown>;
          old: Record<string, unknown>;
        });
      },
    )
    .subscribe(afterGap(recoverTasks));
}

function releaseTasksRealtimeSubscription() {
  tasksRealtimeRefCount = Math.max(0, tasksRealtimeRefCount - 1);

  if (tasksRealtimeRefCount > 0) {
    return;
  }

  dropTasksChannel();
}

/**
 * Lay a server read over the rows on screen, which may have changed since it
 * began. `known` holds the ids shown then: one gone since was deleted, one new
 * since was created, and a newer or saving copy is kept.
 */
function mergeTaskRead(rows: Task[], known: Set<string>, userId: string, partial = false): Task[] {
  const current = useAppStore.getState().tasks.filter((task) => task.user_id === userId);
  const shown = new Set(current.map((task) => task.id));
  const read = new Set(rows.map((task) => task.id));
  return [
    ...preferNewerByUpdatedAt(rows.filter((task) => shown.has(task.id) || !known.has(task.id)), current),
    // A partial read cannot prove a deletion.
    ...current.filter((task) => (partial || !known.has(task.id)) && !read.has(task.id)),
  ];
}

function normalizeDate(value: string): string {
  const normalized = parseDateInput(value);
  return normalized ? todayKey(normalized) : value;
}

export const completionToastId = (taskId: string | undefined) => `task-completed-${taskId}`;

const TASK_ERROR_MESSAGE: Record<string, string> = {
  create: "Failed to create task. Please try again.",
  update: "Failed to update task. Please try again.",
  delete: "Failed to delete task. Please try again.",
  restore: "Failed to restore task. Please try again.",
};

export function useTasks(
  userId: string | undefined,
  { owner = true }: UseTasksOptions = {},
) {
  const [fetchError, setFetchError] = useState<string | null>(null);
  const setGlobalTasks = useAppStore(selectSetTasks);
  const setGlobalTasksLoading = useAppStore((state) => state.setTasksLoading);
  const setDataSyncError = useAppStore((state) => state.setDataSyncError);

  const crud = useEntityCrud<Task, Partial<Task>, string>({
    userId,
    items: selectTasks,
    setItems: selectSetTasks,
    loading: selectTasksLoading,
    selected: selectSelectedTask,
    setSelected: selectSetSelectedTask,
    entityLabel: "Task",
    entityPlural: "tasks",
    createVerb: "create",
    tableName: "tasks",
    sort: sortTasksByDueDate,
    prepareCreate: (taskData, uid, fail) => {
      if (!taskData.title || !taskData.title.trim()) {
        fail("Task title is required");
        return null;
      }
      if (taskData.title.length > 255) {
        fail("Task title exceeds 255 characters");
        return null;
      }
      if (taskData.description && taskData.description.length > 1000) {
        fail("Task description exceeds 1000 characters");
        return null;
      }

      if (taskData.subtasks !== undefined && !validTaskSubtasks(taskData.subtasks)) {
        fail("Use up to 50 subtasks with titles of 1–200 characters.");
        return null;
      }
      const cleanData: Partial<Task> = {
        user_id: uid,
        title: taskData.title.trim(),
        completed: false,
        priority: taskData.priority || "medium",
        ...(taskData.subtasks !== undefined ? { subtasks: taskData.subtasks } : {}),
      };
      if (taskData.description && taskData.description.trim()) {
        cleanData.description = taskData.description.trim();
      }
      if (taskData.due_date && taskData.due_date.trim()) {
        cleanData.due_date = normalizeDate(taskData.due_date.trim());
      }
      if (taskData.category && taskData.category.trim()) {
        cleanData.category = taskData.category.trim();
      }
      if (taskData.source_idea_id) cleanData.source_idea_id = taskData.source_idea_id;
      if (taskData.project_id && taskData.project_id.trim()) {
        cleanData.project_id = taskData.project_id.trim();
      }
      return cleanData;
    },
    insert: async (payload) => {
      // A racing promotion must not update the existing task or award creation XP.
      const result = payload.source_idea_id
        ? await supabase.from("tasks").upsert(payload, {
            onConflict: "user_id,source_idea_id",
            ignoreDuplicates: true,
          }).select().maybeSingle()
        : await supabase.from("tasks").insert(payload).select().single();
      return { data: result.data ?? null, error: result.error };
    },
    prepareUpdate: (_current, updates, fail) => {
      if (updates.title && updates.title.length > 255) {
        fail("Task title exceeds 255 characters");
        return null;
      }
      if (updates.description && updates.description.length > 1000) {
        fail("Task description exceeds 1000 characters");
        return null;
      }
      const sanitized: Partial<Task> = { ...updates };
      if (typeof sanitized.due_date === "string" && sanitized.due_date.trim()) {
        sanitized.due_date = normalizeDate(sanitized.due_date.trim());
      }
      return sanitized;
    },
    xpCreate: { reward: XP_REWARDS.CREATE_TASK, action: "create_task" },
    clientAssignedId: true,
    resyncSelectedOnDeleteRevert: true,
    afterUpdateSuccess: (uid, payload, snapshot, actionDay, confirmedField) => {
      if (snapshot && actionDay && typeof payload.completed === "boolean" && confirmedField("completed")) {
        useTodayPlanStore.getState().recordCompletion(snapshot, payload.completed, actionDay);
      }
      // XP + celebration only when completing, not un-completing
      if (payload.completed && !snapshot?.completed) {
        // The id lets a view replace this toast (Today adds Undo to it).
        toast.success("Task completed! 🎉", { id: completionToastId(snapshot?.id) });
        awardXPAndNotify(uid, XP_REWARDS.COMPLETE_TASK, "complete_task");
      }
    },
    onError: (op, _err, setError, toastOptions) => {
      const message = TASK_ERROR_MESSAGE[op];
      setError(message);
      toast.error(message, toastOptions);
    },
  });

  const taskRead = useRef(0);
  /** Only the first read on mount shows the saved copy; later reads keep the live rows. */
  const fetchTasks = useCallback(async (initial = false) => {
    if (!owner || !userId) return;

    const request = ++taskRead.current;
    const isCurrent = () => request === taskRead.current;
    // A background reread must not swap a filled screen for a loading state.
    const before = useAppStore.getState();
    if (!hasSnapshot(before.dataSyncStatus.tasks) && (initial || before.tasks.length === 0)) {
      setGlobalTasksLoading(true);
    }
    setFetchError(null);
    useAppStore.getState().beginDataSync("tasks");

    try {
      const cacheKey = cacheKeyForList("tasks", userId);

      // Read-through cache: render cached rows instantly while revalidating.
      try {
        const cached = initial ? await readListCache<Task>(cacheKey) : null;
        // Rows already read from the server this session are at least as new.
        if (cached && isCurrent() && !useAppStore.getState().dataSyncStatus.tasks?.checkedAt) {
          const saved = cached.data.filter((task) => isValidRow("tasks", task));
          setGlobalTasks(sortTasksByDueDate(mergeTaskRead(saved, new Set(), userId, true)));
          if (cached.stale) {
            markStaleKeys(cacheKey);
          } else {
            clearStaleKeys(cacheKey);
          }
          useAppStore.getState().markDataCached("tasks");
          if (!cached.data.length) setGlobalTasksLoading(false);
        }
      } catch {
        // Cache must never break list reads.
      }

      const direct = async (signal: AbortSignal): Promise<Task[]> => {
        const { data, error: fetchError } = await abortable(supabase
          .from("tasks")
          .select("*")
          .eq("user_id", userId)
          .order("due_date", { ascending: true, nullsFirst: false }), signal);
        if (fetchError) throw fetchError;
        return checkRows<Task>("tasks", data || []);
      };

      const known = new Set(useAppStore.getState().tasks.map((task) => task.id));
      let rows: Task[];
      try {
        const result = await withDeadline((signal) => retryOnRateLimit(
          () => listWithGatewayFallback<Task>("tasks", { limit: 100 }, direct, signal),
          (ms) => waitWithinReadDeadline(ms, signal),
        ));
        rows = result.data;
      } catch (fetchError) {
        if (!isCurrent()) return;
        logger.error("Failed to fetch tasks", fetchError);
        if (fetchError instanceof RowContractError) {
          setGlobalTasks(sortTasksByDueDate(mergeTaskRead(fetchError.rows as Task[], known, userId, true)));
        }
        const [message, kind] = describeReadFailure("tasks", fetchError);
        setFetchError(message);
        setDataSyncError("tasks", message, kind);
        return;
      }
      if (!isCurrent()) return;
      setGlobalTasks(sortTasksByDueDate(mergeTaskRead(rows, known, userId)));
      useAppStore.getState().markDataSynced("tasks");
      try {
        await writeListCache(cacheKey, rows);
      } catch {
        // Best-effort.
      }
      clearStaleKeys(cacheKey);
    } catch (fetchError) {
      if (!isCurrent()) return;
      logger.error("Failed to fetch tasks", fetchError);
      const [message, kind] = describeReadFailure("tasks", fetchError);
      setFetchError(message);
      setDataSyncError("tasks", message, kind);
    } finally {
      if (isCurrent()) setGlobalTasksLoading(false);
    }
  }, [
    owner,
    setDataSyncError,
    setGlobalTasks,
    setGlobalTasksLoading,
    userId,
  ]);

  const refreshTasks = useCallback(async () => {
    if (owner) {
      await fetchTasks();
      return;
    }

    if (userId) {
      useAppStore.getState().retryDataSync("tasks");
    }
  }, [fetchTasks, owner, userId]);

  useEffect(() => {
    if (!owner) return;

    if (!userId) {
      setGlobalTasks([]);
      setGlobalTasksLoading(false);
      return;
    }

    void fetchTasks(true);

    // Retry signal: Dashboard may trigger a tasks retry without mounting this
    // hook, so listen to the store-level counter and refetch when it bumps.
    const retryUnsub = useAppStore.subscribe((state, prevState) => {
      if (
        state.dataSyncRetryCounters.tasks !==
        prevState.dataSyncRetryCounters.tasks
      ) {
        void fetchTasks();
      }
    });

    acquireTasksRealtimeSubscription(userId);

    return () => {
      retryUnsub();
      releaseTasksRealtimeSubscription();
    };
  }, [
    fetchTasks,
    owner,
    setGlobalTasks,
    setGlobalTasksLoading,
    userId,
  ]);

  // Keep the dialog snapshot as the precondition, not the realtime store's
  // latest row. The database checks and updates it atomically.
  const saveChecklistEdit = useCallback(async (original: Task, updates: Partial<Task>) => {
    if (!userId || original.user_id !== userId || !validTaskSubtasks(updates.subtasks) ||
      !updates.title?.trim() || updates.title.length > 255 ||
      (updates.description?.length ?? 0) > 1000) return "failed";
    const payload = { ...updates };
    if (typeof payload.due_date === "string" && payload.due_date.trim()) {
      payload.due_date = normalizeDate(payload.due_date.trim());
    }
    const query = supabase.from("tasks").update(payload)
      .eq("id", original.id).eq("user_id", userId);
    const { data, error } = await (original.updated_at == null
      ? query.is("updated_at", null)
      : query.eq("updated_at", original.updated_at)).select("*").maybeSingle();
    if (error) return "failed";
    if (!data) return "conflict";
    if (useAppStore.getState().tasks.some(task => task.id === original.id && task.user_id === userId)) {
      const saved = data as Task;
      const store = useAppStore.getState();
      store.setTasks(sortTasksByDueDate(store.tasks.map(task =>
        task.id === saved.id && task.updated_at === original.updated_at ? saved : task,
      )));
      if (store.selectedTask?.id === saved.id) {
        store.setSelectedTask(useAppStore.getState().tasks.find(task => task.id === saved.id) ?? null);
      }
    }
    return "saved";
  }, [userId]);

  const updateTask = useCallback((taskId: string, updates: Partial<Task>) => {
    const task = typeof updates.completed === "boolean"
      ? useAppStore.getState().tasks.find((item) => item.id === taskId) : undefined;
    const actionDay = task && typeof updates.completed === "boolean"
      ? completionActionDay(task, updates.completed) : undefined;
    return crud.update(taskId, updates, actionDay);
  }, [crud.update]);

  const completeTask = useCallback(
    async (taskId: string): Promise<boolean> => {
      const task = useAppStore.getState().tasks.find((t) => t.id === taskId);
      if (!task) return false;
      return updateTask(taskId, { completed: !task.completed });
    },
    [updateTask],
  );

  // Set-completed (not toggle): safe to repeat from a receipt, a toast, or a
  // second tab that already finished the task.
  const markTaskDone = useCallback(
    async (taskId: string): Promise<boolean> => {
      const task = useAppStore.getState().tasks.find((t) => t.id === taskId);
      if (!task) return false;
      if (task.completed) return true;
      return updateTask(taskId, { completed: true });
    },
    [updateTask],
  );

  return {
    tasks: crud.items,
    loading: crud.loading,
    error: crud.error ?? fetchError,
    createTask: crud.create,
    updateTask,
    saveChecklistEdit,
    completeTask,
    markTaskDone,
    deleteTask: crud.delete,
    restoreTask: crud.restore,
    refreshTasks,
  };
}
