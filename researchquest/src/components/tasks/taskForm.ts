import type { Task, TaskSubtask } from "../../types/database";
import { taskSubtasks } from "../../utils/taskSubtasks";
import { dateInputValue } from "../../utils/time";
import { UNASSIGNED } from "./taskTypes";
import type { FormCategory, TaskCategory, TaskPriority } from "./taskTypes";

export interface TaskFormValues {
  title: string;
  description: string;
  priority: TaskPriority;
  category: FormCategory;
  dueDate: string;
  projectId: string;
  subtasks: TaskSubtask[];
}

export const EMPTY_TASK_FORM: TaskFormValues = {
  title: "",
  description: "",
  priority: "medium",
  category: UNASSIGNED,
  dueDate: "",
  projectId: "",
  subtasks: [],
};

export function taskFormValues(task: Task): TaskFormValues {
  return {
    title: task.title,
    description: task.description || "",
    priority: task.priority,
    category: (task.category as TaskCategory) || UNASSIGNED,
    dueDate: dateInputValue(task.due_date),
    projectId: task.project_id || "",
    subtasks: taskSubtasks(task),
  };
}

/** The create payload: empty fields are left out so the database defaults apply. */
export function newTaskInput(values: TaskFormValues, withSubtasks: boolean): Partial<Task> {
  const description = values.description.trim();
  const projectId = values.projectId.trim();
  return {
    title: values.title.trim(),
    priority: values.priority,
    ...(withSubtasks && values.subtasks.length ? { subtasks: values.subtasks } : {}),
    ...(description ? { description } : {}),
    ...(values.category ? { category: values.category } : {}),
    ...(values.dueDate ? { due_date: values.dueDate } : {}),
    ...(projectId ? { project_id: projectId } : {}),
  };
}

/** A fresh, unsaved copy: nothing done yet, and no inherited deadline. */
export function duplicateTaskForm(task: Task): TaskFormValues {
  const values = taskFormValues(task);
  return { ...values, dueDate: "", subtasks: values.subtasks.map((item) => ({ ...item, done: false })) };
}
