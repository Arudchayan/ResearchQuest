import type { Task, TaskSubtask } from "../../types/database";
import { taskSubtasks } from "../../utils/taskSubtasks";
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
    dueDate: task.due_date || "",
    projectId: task.project_id || "",
    subtasks: taskSubtasks(task),
  };
}
