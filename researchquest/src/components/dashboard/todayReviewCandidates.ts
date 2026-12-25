import type { Task } from "../../types/database";
import { dateInputValue } from "../../utils/time";

export function reviewCandidates(tasks: readonly Task[], ownerId: string, day: string, planned: ReadonlySet<string>) {
  const priority = { high: 0, medium: 1, low: 2 } as const;
  const seen = new Set<string>();
  return tasks.flatMap((task) => {
    if (!ownerId || task.user_id !== ownerId || task.completed || planned.has(task.id) || seen.has(task.id)) return [];
    const due = dateInputValue(task.due_date);
    // Due-today items already appear automatically in Today.
    if (due === day) return [];
    seen.add(task.id);
    return [{ task, due, reason: due ? due < day ? "Overdue" : "Upcoming" : "No due date" }];
  }).sort((a, b) => (a.due || "9999-12-31").localeCompare(b.due || "9999-12-31") ||
    priority[a.task.priority] - priority[b.task.priority] || a.task.title.localeCompare(b.task.title) || a.task.id.localeCompare(b.task.id));
}
