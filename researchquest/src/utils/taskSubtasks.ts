import type { Task, TaskSubtask } from "../types/database";

export const MAX_SUBTASKS = 50;
export const MAX_SUBTASK_TITLE = 200;

export function validTaskSubtasks(value: unknown): value is TaskSubtask[] {
  if (!Array.isArray(value) || value.length > MAX_SUBTASKS) return false;
  const ids = new Set<string>();
  for (const item of value) {
    if (!item || typeof item !== "object" ||
        typeof item.id !== "string" || !item.id || [...item.id].length > 80 ||
        typeof item.title !== "string" || !item.title.trim() || [...item.title].length > MAX_SUBTASK_TITLE ||
        typeof item.done !== "boolean" || ids.has(item.id)) return false;
    ids.add(item.id);
  }
  return true;
}

export function taskSubtasks(task: Task): TaskSubtask[] {
  return validTaskSubtasks(task.subtasks) ? task.subtasks : [];
}
