import { DEFAULT_TASK_FILTERS, type TaskFilters } from "./taskFilters";
import type { TaskGrouping } from "./taskGroups";
import { CATEGORIES, INBOX_FILTER, PRIORITIES, type SortOption } from "./taskTypes";

/** How the task list is filtered and laid out, remembered per account on this device. */
export interface TaskView {
  filters: TaskFilters;
  sort: SortOption;
  groupBy: TaskGrouping;
  compact: boolean;
}

export const DEFAULT_TASK_VIEW: TaskView = { filters: DEFAULT_TASK_FILTERS, sort: "due_date", groupBy: "none", compact: false };

const key = (userId: string) => `rq_task_view_${userId}`;
const oneOf = <T>(value: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(value as T) ? value as T : fallback;
const text = (value: unknown, fallback: string) =>
  typeof value === "string" && value !== "" && value.length <= 100 ? value : fallback;
const day = (value: unknown) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "";

/** Stored values are untrusted: anything unrecognised falls back to its default. */
export function loadTaskView(userId: string): TaskView {
  try {
    const { filters, sort, groupBy, compact } = JSON.parse(localStorage.getItem(key(userId))!);
    const priorities: unknown = filters?.priorities;
    return {
      filters: {
        status: oneOf(filters?.status, ["all", "pending", "completed", "overdue"], "all"),
        category: oneOf(filters?.category, ["all", INBOX_FILTER, ...CATEGORIES], "all"),
        project: text(filters?.project, "all"),
        course: text(filters?.course, "all"),
        priorities: PRIORITIES.filter((priority) => Array.isArray(priorities) && priorities.includes(priority)),
        due: oneOf(filters?.due, ["any", "none", "range"], "any"),
        dueFrom: day(filters?.dueFrom),
        dueTo: day(filters?.dueTo),
        query: "",
      },
      sort: oneOf(sort, ["due_date", "priority", "recent"], "due_date"),
      groupBy: oneOf(groupBy, ["none", "category", "deadline"], "none"),
      compact: compact === true,
    };
  } catch {
    return DEFAULT_TASK_VIEW;
  }
}

/** Store, or with null forget, the view. The search text is never kept. */
export function saveTaskView(userId: string, view: TaskView | null): void {
  try {
    if (view) localStorage.setItem(key(userId), JSON.stringify({ ...view, filters: { ...view.filters, query: "" } }));
    else localStorage.removeItem(key(userId));
  } catch {
    // Storage may be full or blocked; the view still holds for this visit.
  }
}
