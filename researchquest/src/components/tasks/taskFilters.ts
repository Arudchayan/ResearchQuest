import { isOverdue } from "../../utils/time";
import type { Task } from "../../types/database";
import { atlasCourseSlug, savedAtlasLessonUrl } from "./savedLessonLink";
import { INBOX_FILTER } from "./taskTypes";
import type { CategoryFilter, TaskFilter, TaskPriority } from "./taskTypes";

/** Everything that narrows the list. The visible tasks are exactly those matching all of it. */
export interface TaskFilters {
  status: TaskFilter;
  category: CategoryFilter;
  project: string;
  course: string;
  /** Empty means every priority. */
  priorities: readonly TaskPriority[];
  query: string;
}

export const DEFAULT_TASK_FILTERS: TaskFilters = {
  status: "all",
  category: "all",
  project: "all",
  course: "all",
  priorities: [],
  query: "",
};

export function hasActiveTaskFilters({ status, category, project, course, priorities, query }: TaskFilters): boolean {
  return status !== "all" || category !== "all" || project !== "all" || course !== "all" ||
    priorities.length > 0 || query.trim() !== "";
}

function matchesCategory(task: Task, category: CategoryFilter): boolean {
  if (category === "all") return true;
  if (category === INBOX_FILTER) return !task.category?.trim();
  return (task.category || "") === category;
}

/** Every filter except the text query, which `useFilteredList` applies. */
export function matchesTaskFilters(task: Task, filters: TaskFilters): boolean {
  const { status, category, project, course, priorities } = filters;
  if (priorities.length > 0 && !priorities.includes(task.priority)) return false;
  if (status === "pending" && task.completed) return false;
  if (status === "completed" && !task.completed) return false;
  if (status === "overdue" && (task.completed || !isOverdue(task.due_date))) return false;
  if (!matchesCategory(task, category)) return false;
  if (project !== "all" && (task.project_id || "") !== project) return false;
  return course === "all" || atlasCourseSlug(savedAtlasLessonUrl(task.description)) === course;
}
