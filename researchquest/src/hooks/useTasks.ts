import { useCallback } from "react";
import { supabase } from "../lib/supabase";
import { XP_REWARDS } from "../utils/gamification";
import { toast } from "sonner";
import { parseDateInput, todayKey } from "../utils/time";
import { useAppStore } from "../store/appStore";
import { completionActionDay, useTodayPlanStore } from "../store/todayPlanStore";
import { useEntityCrud, awardXPAndNotify, type AppStoreState } from "./useEntityCrud";
import { validTaskSubtasks } from "../utils/taskSubtasks";
import { sortTasksByDueDate } from "../utils/taskOrder";
import { TASKS } from "../lib/rowTables";
import type { Task } from "../types/database";

export type { Task } from "../types/database";

const selectTasks = (state: AppStoreState) => state.tasks;
const selectSetTasks = (state: AppStoreState) => state.setTasks;
const selectTasksLoading = (state: AppStoreState) => state.tasksLoading;
const selectSelectedTask = (state: AppStoreState) => state.selectedTask;
const selectSetSelectedTask = (state: AppStoreState) => state.setSelectedTask;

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

/** Create, edit and complete tasks. `useDataSync` owns reading them. */
export function useTasks(userId: string | undefined) {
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
    table: TASKS,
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
      if (updates.title !== undefined && !updates.title.trim()) {
        fail("Task title is required");
        return null;
      }
      if (updates.subtasks !== undefined && !validTaskSubtasks(updates.subtasks)) {
        fail("Use up to 50 subtasks with titles of 1–200 characters.");
        return null;
      }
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
    afterUpdateSuccess: (uid, payload, snapshot, actionDay) => {
      if (snapshot && actionDay && typeof payload.completed === "boolean") {
        useTodayPlanStore.getState().recordCompletion(snapshot, payload.completed, actionDay);
      }
      // XP + celebration only when completing, not un-completing
      if (payload.completed && !snapshot?.completed) {
        // The id lets a view replace this toast (Today adds Undo to it).
        toast.success("Task completed! 🎉", { id: completionToastId(snapshot?.id) });
        awardXPAndNotify(uid, XP_REWARDS.COMPLETE_TASK, "complete_task");
      }
    },
    onError: (op, _err, setError) => {
      const message = TASK_ERROR_MESSAGE[op];
      setError(message);
      toast.error(message);
    },
  });

  const { save } = crud;
  /** Save a task form that opened on `original`, which may have changed since. */
  const saveTaskEdit = useCallback(
    async (original: Task, updates: Partial<Task>) => (await save(original.id, updates, undefined, original)).status,
    [save],
  );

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
    error: crud.error,
    createTask: crud.create,
    updateTask,
    saveTaskEdit,
    completeTask,
    markTaskDone,
    deleteTask: crud.delete,
    restoreTask: crud.restore,
  };
}
