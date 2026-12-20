import { parseDateInput, todayKey } from "./time";

/** Local calendar days ahead (inclusive of today) that count as "due soon". */
export const DUE_SOON_WINDOW_DAYS = 7;

interface DueSoonCandidate {
  completed: boolean;
  due_date?: string | null;
}

/**
 * Incomplete tasks due from today through the next `windowDays` local calendar
 * days, soonest first. Overdue, undated and completed tasks are excluded —
 * overdue work belongs in Needs Attention.
 */
export function selectDueSoonTasks<T extends DueSoonCandidate>(
  tasks: readonly T[],
  now: Date = new Date(),
  limit = 3,
  windowDays = DUE_SOON_WINDOW_DAYS,
): T[] {
  const start = todayKey(now);
  const endDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + windowDays);
  const end = todayKey(endDate);

  const dated: { task: T; key: string }[] = [];
  for (const task of tasks) {
    if (task.completed) continue;
    const parsed = parseDateInput(task.due_date);
    if (!parsed) continue;
    const key = todayKey(parsed);
    if (key < start || key > end) continue;
    dated.push({ task, key });
  }
  dated.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return dated.slice(0, limit).map((entry) => entry.task);
}
