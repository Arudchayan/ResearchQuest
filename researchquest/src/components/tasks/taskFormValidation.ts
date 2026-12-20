export const TASK_TITLE_LIMIT = 255;
export const TASK_DESCRIPTION_LIMIT = 1000;

export type TaskFieldName = "title" | "description" | "project";
export type TaskFieldErrors = Partial<Record<TaskFieldName, string>>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidProjectId(value: string): boolean {
  return UUID.test(value);
}

/**
 * Field rules shared by create and update. The limits mirror the ones the
 * task writes enforce, so the form reports them before a write is attempted.
 */
export function validateTaskFields(values: {
  title: string;
  description: string;
  projectId: string;
}): TaskFieldErrors {
  const errors: TaskFieldErrors = {};
  const title = values.title.trim();
  const description = values.description.trim();
  const projectId = values.projectId.trim();
  if (title.length > TASK_TITLE_LIMIT) {
    errors.title = `Title must be ${TASK_TITLE_LIMIT} characters or fewer (currently ${title.length}).`;
  }
  if (description.length > TASK_DESCRIPTION_LIMIT) {
    errors.description = `Description must be ${TASK_DESCRIPTION_LIMIT} characters or fewer (currently ${description.length}).`;
  }
  if (projectId && !isValidProjectId(projectId)) {
    errors.project = "Project ID must be a valid UUID.";
  }
  return errors;
}
