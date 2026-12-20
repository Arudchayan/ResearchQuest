import type { Task } from "../../types/database";
import { PRIORITY_ORDER } from "./taskTypes";
import type { SortOption } from "./taskTypes";

// ISO strings compare lexically, so no Date parsing is needed per comparison.
const NO_DUE_DATE = "9999-12-31";

function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a > b ? 1 : -1;
}

/**
 * Comparator for the Task Manager list. Equal sort keys fall through to a
 * final id comparison, so the order is stable across repeated renders and a
 * row always compares as zero against itself.
 */
export function compareTasks(a: Task, b: Task, sortOption: SortOption): number {
  const byId = () => compareText(a.id, b.id);
  const byDue = () => compareText(a.due_date || NO_DUE_DATE, b.due_date || NO_DUE_DATE);
  // Newest first.
  const byNewest = () => compareText(b.created_at ?? "", a.created_at ?? "");

  if (sortOption === "priority") {
    if (a.completed !== b.completed) return Number(a.completed) - Number(b.completed);
    return (
      (PRIORITY_ORDER[a.priority] ?? PRIORITY_ORDER.medium) -
        (PRIORITY_ORDER[b.priority] ?? PRIORITY_ORDER.medium) ||
      byDue() ||
      byNewest() ||
      byId()
    );
  }
  if (sortOption === "recent") return byNewest() || byId();
  // Due date: oldest-created first among equal due dates.
  return byDue() || compareText(a.created_at ?? "", b.created_at ?? "") || byId();
}
