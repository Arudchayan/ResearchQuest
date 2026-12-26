import type { Task } from "../types/database";
import { parseDateInput } from "./time";

/** Soonest due first, then undated tasks; ties go to the one created first. */
export function sortTasksByDueDate(taskList: Task[]): Task[] {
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
