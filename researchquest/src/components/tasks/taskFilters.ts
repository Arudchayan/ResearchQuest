import { dateInputValue, isOverdue } from "../../utils/time";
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
  /** "none" is undated work; "range" is an inclusive span of local days. */
  due: "any" | "none" | "range";
  /** Date-input values; a blank end leaves that side of the range open. */
  dueFrom: string;
  dueTo: string;
  query: string;
}

export const DEFAULT_TASK_FILTERS: TaskFilters = {
  status: "all",
  category: "all",
  project: "all",
  course: "all",
  priorities: [],
  due: "any",
  dueFrom: "",
  dueTo: "",
  query: "",
};

const narrowsByDue = ({ due, dueFrom, dueTo }: TaskFilters) => due === "none" || (due === "range" && Boolean(dueFrom || dueTo));

export function hasActiveTaskFilters(filters: TaskFilters): boolean {
  const { status, category, project, course, priorities, query } = filters;
  return narrowsByDue(filters) || status !== "all" || category !== "all" || project !== "all" || course !== "all" ||
    priorities.length > 0 || query.trim() !== "";
}

function matchesCategory(task: Task, category: CategoryFilter): boolean {
  if (category === "all") return true;
  if (category === INBOX_FILTER) return !task.category?.trim();
  return (task.category || "") === category;
}

function matchesDue(task: Task, filters: TaskFilters): boolean {
  if (!narrowsByDue(filters)) return true;
  const day = dateInputValue(task.due_date);
  const { due, dueFrom, dueTo } = filters;
  if (due === "none") return day === "";
  return day !== "" && (dueFrom === "" || day >= dueFrom) && (dueTo === "" || day <= dueTo);
}

/** Every filter except the text query, which `useFilteredList` applies. */
export function matchesTaskFilters(task: Task, filters: TaskFilters): boolean {
  const { status, category, project, course, priorities } = filters;
  if (priorities.length > 0 && !priorities.includes(task.priority)) return false;
  if (status === "pending" && task.completed) return false;
  if (status === "completed" && !task.completed) return false;
  if (status === "overdue" && (task.completed || !isOverdue(task.due_date))) return false;
  if (!matchesCategory(task, category)) return false;
  if (!matchesDue(task, filters)) return false;
  if (project !== "all" && (task.project_id || "") !== project) return false;
  return course === "all" || atlasCourseSlug(savedAtlasLessonUrl(task.description)) === course;
}
