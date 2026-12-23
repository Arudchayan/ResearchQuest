import type { Task } from "../../types/database";
import { deadlineOf } from "./taskDates";
import { CATEGORIES } from "./taskTypes";

export type TaskGrouping = "none" | "category" | "deadline";

export interface TaskGroup {
  label: string;
  tasks: Task[];
}

const UNCATEGORIZED = "Unassigned";
const DEADLINE_GROUPS = ["Overdue", "Today", "Upcoming", "No due date", "Earlier"];

function deadlineGroup(task: Task, now: Date): string {
  const deadline = deadlineOf(task.due_date, now);
  if (deadline === "past") return task.completed ? "Earlier" : "Overdue";
  if (deadline === "today") return "Today";
  return deadline === "none" ? "No due date" : "Upcoming";
}

/** Splits the visible tasks under headings, keeping their sort order within each. */
export function groupTasks(tasks: readonly Task[], by: "category" | "deadline", now: Date = new Date()): TaskGroup[] {
  const groups = new Map<string, Task[]>();
  for (const task of tasks) {
    const label = by === "category" ? task.category?.trim() || UNCATEGORIZED : deadlineGroup(task, now);
    const group = groups.get(label);
    if (group) group.push(task);
    else groups.set(label, [task]);
  }
  // Unrecognised categories keep their own heading, ahead of Unassigned.
  const order: readonly string[] = by === "category" ? CATEGORIES : DEADLINE_GROUPS;
  const rank = (label: string) => {
    const index = order.indexOf(label);
    if (index >= 0) return index;
    return label === UNCATEGORIZED ? order.length + 1 : order.length;
  };
  return Array.from(groups, ([label, items]) => ({ label, tasks: items }))
    .sort((a, b) => rank(a.label) - rank(b.label));
}

export const PAGE_SIZE = 100;

export interface TaskSection {
  /** Absent when the list is not grouped. */
  label?: string;
  /** Matching tasks in the group, listed or not. */
  count: number;
  tasks: Task[];
}

/** The first `limit` rows in display order, under their headings. */
export function listSections(tasks: readonly Task[], by: TaskGrouping, limit: number): { sections: TaskSection[]; listed: Task[] } {
  const groups: { label?: string; tasks: readonly Task[] }[] = by === "none" ? [{ tasks }] : groupTasks(tasks, by);
  const sections: TaskSection[] = [];
  const listed: Task[] = [];
  for (const { label, tasks: all } of groups) {
    const shown = all.slice(0, limit - listed.length);
    if (shown.length === 0) break;
    listed.push(...shown);
    sections.push({ ...(label ? { label } : {}), count: all.length, tasks: shown });
  }
  return { sections, listed };
}
