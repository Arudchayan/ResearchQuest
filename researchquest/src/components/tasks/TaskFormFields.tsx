import { useMemo } from "react";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { DueDatePresets } from "./DueDatePresets";
import { CATEGORIES, PRIORITIES, UNASSIGNED } from "./taskTypes";
import type { FormCategory, TaskPriority } from "./taskTypes";
import type { TaskFieldErrors, TaskFieldName } from "./taskFormValidation";
import type { TaskFormValues } from "./taskForm";
import { projectLabel, projectOptionLabels } from "./taskProjects";
import type { ProjectChoice } from "./taskProjects";

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="mt-1 text-small text-destructive">
      {message}
    </p>
  );
}

const fieldErrorProps = (errors: TaskFieldErrors, field: TaskFieldName) =>
  errors[field]
    ? { "aria-invalid": true as const, "aria-describedby": `task-${field}-error` }
    : {};

interface TaskFormFieldsProps {
  values: TaskFormValues;
  onChange: (patch: Partial<TaskFormValues>) => void;
  fieldErrors: TaskFieldErrors;
  onClearError: (field: TaskFieldName) => void;
  projects: readonly ProjectChoice[];
  projectNames: ReadonlyMap<string, string>;
  autoFocusTitle: boolean;
}

export function TaskFormFields({ values, onChange, fieldErrors, onClearError, projects, projectNames, autoFocusTitle }: TaskFormFieldsProps) {
  const optionLabels = useMemo(() => projectOptionLabels(projectNames), [projectNames]);
  return (
    <>
      {/* Title */}
      <div>
        <Label
          htmlFor="task-title"
          className="mb-2 block text-small font-medium text-text-primary"
        >
          Title
        </Label>
        <Input
          id="task-title"
          type="text"
          value={values.title}
          onChange={(e) => {
            onChange({ title: e.target.value });
            onClearError("title");
          }}
          className="bg-bg-base text-small"
          placeholder="What needs to be done?"
          autoFocus={autoFocusTitle}
          {...fieldErrorProps(fieldErrors, "title")}
        />
        <FieldError id="task-title-error" message={fieldErrors.title} />
      </div>

      {/* Description */}
      <div>
        <Label
          htmlFor="task-description"
          className="mb-2 block text-small font-medium text-text-primary"
        >
          Description (Optional)
        </Label>
        <textarea
          id="task-description"
          value={values.description}
          onChange={(e) => {
            onChange({ description: e.target.value });
            onClearError("description");
          }}
          className="min-h-20 w-full resize-y rounded-control border border-border-moderate bg-bg-base px-3 py-2 text-small text-text-primary focus:outline-hidden focus:ring-2 focus:ring-focus"
          placeholder="Add more details..."
          {...fieldErrorProps(fieldErrors, "description")}
        />
        <FieldError id="task-description-error" message={fieldErrors.description} />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {/* Priority */}
        <div>
          <Label
            htmlFor="task-priority"
            className="mb-2 block text-small font-medium text-text-primary"
          >
            Priority
          </Label>
          <select
            id="task-priority"
            value={values.priority}
            onChange={(e) =>
              onChange({ priority: e.target.value as TaskPriority })
            }
            className="min-h-11 w-full rounded-control border border-border-moderate bg-bg-base px-3 py-2 text-small text-text-primary focus:outline-hidden focus:ring-2 focus:ring-focus capitalize md:min-h-0"
          >
            {PRIORITIES.map((p) => (
              <option key={p} value={p} className="capitalize">
                {p}
              </option>
            ))}
          </select>
        </div>

        {/* Category */}
        <div>
          <Label
            htmlFor="task-category"
            className="mb-2 block text-small font-medium text-text-primary"
          >
            Category
          </Label>
          <select
            id="task-category"
            value={values.category}
            onChange={(e) =>
              onChange({ category: e.target.value as FormCategory })
            }
            className="min-h-11 w-full rounded-control border border-border-moderate bg-bg-base px-3 py-2 text-small text-text-primary focus:outline-hidden focus:ring-2 focus:ring-focus md:min-h-0"
          >
            <option value={UNASSIGNED}>Unassigned</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Due Date */}
      <div>
        <Label
          htmlFor="task-due-date"
          className="mb-2 block text-small font-medium text-text-primary"
        >
          Due Date
        </Label>
        <Input
          id="task-due-date"
          type="date"
          value={values.dueDate}
          onChange={(e) => onChange({ dueDate: e.target.value })}
          className="bg-bg-base text-small"
        />
        <DueDatePresets value={values.dueDate} onChange={(dueDate) => onChange({ dueDate })} />
      </div>

      {/* Project */}
      <div>
        <Label
          htmlFor="task-project"
          className="mb-2 block text-small font-medium text-text-primary"
        >
          Project (Optional)
        </Label>
        <select
          id="task-project"
          value={values.projectId}
          onChange={(e) => {
            onChange({ projectId: e.target.value });
            onClearError("project");
          }}
          className="min-h-11 w-full rounded-control border border-border-moderate bg-bg-base px-3 py-2 text-small text-text-primary focus:outline-hidden focus:ring-2 focus:ring-focus md:min-h-0"
          {...fieldErrorProps(fieldErrors, "project")}
        >
          <option value="">No project</option>
          {values.projectId && !projectNames.has(values.projectId) && (
            <option value={values.projectId}>{projectLabel(optionLabels, values.projectId)}</option>
          )}
          {projects.map((project) => (
            <option key={project.id} value={project.id}>
              {projectLabel(optionLabels, project.id)}
            </option>
          ))}
        </select>
        <FieldError id="task-project-error" message={fieldErrors.project} />
      </div>
    </>
  );
}
