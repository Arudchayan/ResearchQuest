export type TaskFilter = "all" | "pending" | "completed" | "overdue";
export type TaskPriority = "high" | "medium" | "low";
export type TaskCategory =
  | "Research"
  | "Reading"
  | "Writing"
  | "Analysis"
  | "Presentation"
  | "Study"
  | "Personal"
  | "Exercise"
  | "Offline";
export type SortOption = "due_date" | "priority" | "recent";

export const PRIORITIES: TaskPriority[] = ["high", "medium", "low"];
export const CATEGORIES: TaskCategory[] = [
  "Research",
  "Reading",
  "Writing",
  "Analysis",
  "Presentation",
  "Study",
  "Personal",
  "Exercise",
  "Offline",
];
export const PRIORITY_ORDER: Record<TaskPriority, number> = {
  high: 0,
  medium: 1,
  low: 2,
};

/** Form value for a task with no category; stored as a null category. */
export const UNASSIGNED = "" as const;
/** Category-filter value that lists tasks with no category. */
export const INBOX_FILTER = "inbox" as const;
export type FormCategory = TaskCategory | typeof UNASSIGNED;
export type CategoryFilter = "all" | typeof INBOX_FILTER | TaskCategory;
