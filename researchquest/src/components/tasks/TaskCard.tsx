import { useId, useState } from "react";
import type { MouseEvent } from "react";
import {
  CheckCircle2,
  Circle,
  Clock,
  AlertCircle,
  Trash2,
  Target,
  Plus,
} from "lucide-react";
import { Badge, type BadgeVariant } from "../ui/Badge";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { taskSubtasks } from "../../utils/taskSubtasks";
import type { Task } from "../../types/database";
import { isOverdue, parseDateInput, todayKey } from "../../utils/time";
import { highlightMatch } from "../../utils/highlight";
import type { TaskCategory, TaskPriority } from "./taskTypes";
import { CATEGORIES } from "./taskTypes";
import { savedAtlasLessonUrl } from "./savedLessonLink";
import { deadlineOf } from "./taskDates";
import { TaskCardMenu } from "./TaskCardMenu";

const priorityBadgeVariants: Record<TaskPriority, BadgeVariant> = {
  high: "priority-high",
  medium: "priority-medium",
  low: "priority-low",
};

export function getPriorityColor(priority: TaskPriority): BadgeVariant {
  // Rows arriving outside the TaskPriority union (stale demo data, realtime
  // payloads) fall back to the neutral variant instead of an undefined Badge.
  return priorityBadgeVariants[priority] ?? "priority-medium";
}

export { isOverdue };

export interface TaskCardProps {
  task: Task;
  onToggleComplete: (task: Task) => Promise<void>;
  onEdit: (task: Task, opener?: HTMLElement) => void;
  onDelete: (id: string) => void;
  onDuplicate?: (task: Task, opener?: HTMLElement) => void;
  onFocus?: (task: Task) => void;
  onAssignCategory?: (task: Task, category: TaskCategory) => void;
  onPinToday?: (task: Task) => void;
  pinnedToday?: boolean;
  compact?: boolean;
  highlightQuery?: string;
  /** h3 when the card sits under a group heading. */
  titleAs?: "h2" | "h3";
}

export function TaskCard({
  task,
  onToggleComplete,
  onEdit,
  onDelete,
  onDuplicate,
  onFocus,
  onAssignCategory,
  onPinToday,
  pinnedToday = false,
  compact = false,
  highlightQuery = "",
  titleAs: Title = "h2",
}: TaskCardProps) {
  const [isCompleting, setIsCompleting] = useState(false);

  const [descriptionExpanded, setDescriptionExpanded] = useState(false);
  const descriptionId = useId();

  const subtasks = taskSubtasks(task);
  const overdue = !task.completed && isOverdue(task.due_date);
  const dueDate = task.due_date ? parseDateInput(task.due_date) : null;
  const dueText = dueDate?.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  const deadline = task.completed ? "none" : deadlineOf(task.due_date);
  const soon = deadline === "today" ? "Due today" : deadline === "tomorrow" ? "Due tomorrow" : null;
  const lessonUrl = savedAtlasLessonUrl(task.description);
  const description = lessonUrl
    ? task.description?.split(/\r?\n/).filter((line) => !line.startsWith("Open lesson: ")).join("\n")
    : task.description;

  const hasLongDescription = (description?.length ?? 0) > 120;

  const handleToggle = async (e: MouseEvent) => {
    e.stopPropagation();
    if (!task.completed) {
      setIsCompleting(true);
      setTimeout(() => setIsCompleting(false), 600);
    }
    await onToggleComplete(task);
  };

  const handleDelete = (e: MouseEvent) => {
    e.stopPropagation();
    onDelete(task.id);
  };

  return (
    <Card
      className={`transition duration-fast ${
        task.completed
          ? "border-border-subtle bg-bg-elevated"
          : overdue
            ? "border-destructive hover:border-destructive hover:shadow-sm"
            : "hover:border-border-strong hover:shadow-sm"
      } ${compact ? "p-3" : "p-4"} ${isCompleting ? "scale-95" : ""}`}
    >
      <div className={`grid grid-cols-[auto_minmax(0,1fr)] items-start sm:flex ${compact ? "gap-2" : "gap-3"}`}>
        {/* Checkbox */}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={handleToggle}
          data-task-action="toggle"
          className={`col-start-1 row-start-2 mt-0.5 shrink-0 rounded-control transition-transform duration-fast ${
            isCompleting ? "scale-125" : ""
          }`}
          aria-label={
            task.completed ? "Mark task as incomplete" : "Mark task as complete"
          }
        >
          {task.completed ? (
            <CheckCircle2
              className="h-5 w-5 text-success"
              aria-hidden="true"
            />
          ) : (
            <Circle
              className="h-5 w-5 text-text-tertiary"
              aria-hidden="true"
            />
          )}
        </Button>

        {/* Content */}
        <div className="contents sm:block sm:min-w-0 sm:flex-1">
          <div
            className={`contents sm:flex sm:flex-wrap sm:items-start sm:justify-between sm:gap-2 ${compact ? "mb-1" : "mb-2"}`}
          >
            <Title
              className={`col-span-full row-start-1 min-w-0 wrap-break-word sm:flex-1 text-small font-semibold ${
                task.completed
                  ? "text-text-secondary line-through"
                  : "text-text-primary"
              }`}
            >
              {highlightMatch(task.title, highlightQuery)}
            </Title>

            <div className="col-start-2 row-start-2 flex flex-wrap items-center gap-1 sm:shrink-0 sm:flex-nowrap">
              {onFocus && !task.completed && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    onFocus(task);
                  }}
                  className="text-small"
                  title={`Open ${task.title} in Focus Studio`}
                  aria-label={`Open in Focus: ${task.title}`}
                >
                  <Target className="h-3.5 w-3.5" aria-hidden="true" />
                  Open in Focus
                </Button>
              )}
              {onPinToday && !task.completed && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={pinnedToday}
                  onClick={(e) => {
                    e.stopPropagation();
                    onPinToday(task);
                  }}
                  className="text-small"
                  title={
                    pinnedToday
                      ? "Pinned to Today. Its due date is unchanged."
                      : "Pin to Today without changing its due date"
                  }
                  aria-label={
                    pinnedToday
                      ? `Pinned to Today: ${task.title}`
                      : `Add to Today: ${task.title}`
                  }
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  {pinnedToday ? "In Today" : "Add to Today"}
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={(event) => onEdit(task, event.currentTarget)}
                className="text-small"
              >
                Edit
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={handleDelete}
                data-task-action="delete"
                className="text-text-tertiary hover:bg-destructive-bg hover:text-destructive"
                title="Delete task"
                aria-label="Delete task"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </Button>
              {onDuplicate && <TaskCardMenu task={task} onDuplicate={onDuplicate} />}
            </div>
          </div>

          {hasLongDescription && (
            <button
              type="button"
              aria-expanded={descriptionExpanded}
              aria-controls={descriptionId}
              onClick={() => setDescriptionExpanded((expanded) => !expanded)}
              className="col-span-full min-h-11 justify-self-start text-small font-medium text-primary-500 underline underline-offset-2 sm:hidden"
            >
              {descriptionExpanded ? "Hide description" : "Show description"}
            </button>
          )}

          {description && (
            <p
              id={descriptionId}
              className={`col-span-full ${hasLongDescription && !descriptionExpanded ? "hidden sm:block" : ""} ${compact ? "mb-2 text-caption" : "mb-3 text-small"} wrap-break-word whitespace-pre-line ${task.completed ? "text-text-tertiary" : "text-text-secondary"}`}
            >
              {highlightMatch(description, highlightQuery)}
            </p>
          )}

          {lessonUrl && (
            <a
              href={lessonUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="col-span-full mb-3 inline-flex min-h-11 items-center text-small font-medium text-primary-500 underline underline-offset-2"
            >
              Return to lesson
            </a>
          )}

          {/* Metadata */}
          <div className="col-span-full row-start-3 flex flex-wrap items-center gap-2 sm:pt-2">
            {subtasks.length > 0 && (
              <Badge variant="neutral" aria-label={`${subtasks.filter(item => item.done).length} of ${subtasks.length} subtasks complete`}>
                {subtasks.filter(item => item.done).length}/{subtasks.length} subtasks
              </Badge>
            )}
            {/* Priority Badge */}
            <Badge variant={getPriorityColor(task.priority)} className="capitalize text-small">
              {task.priority}
            </Badge>

            {/* Category Badge */}
            <Badge variant="neutral" className="font-medium text-small">
              {task.category || "Inbox"}
            </Badge>
            {!task.category && onAssignCategory && (
                  <select
                    value=""
                    onChange={(e) => onAssignCategory(task, e.target.value as TaskCategory)}
                    data-task-action="category"
                    aria-label={`Assign category for ${task.title}`}
                    className="min-h-11 rounded-control border border-border-moderate bg-bg-base px-2 py-1 text-small text-text-secondary focus:outline-hidden focus:ring-2 focus:ring-focus md:min-h-0"
                  >
                    <option value="" disabled>Assign…</option>
                    {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                  </select>
            )}

            {/* Due Date: relative wording for near deadlines, always with the exact day. */}
            {dueDate && (
              overdue ? (
                <Badge variant="priority-overdue" className="font-medium text-small">
                  <AlertCircle className="h-3 w-3" aria-hidden="true" />
                  <time dateTime={todayKey(dueDate)}>{dueText}</time>
                  <span>(Overdue)</span>
                </Badge>
              ) : (
                <span className="inline-flex items-center gap-1 text-caption text-text-tertiary">
                  <Clock className="h-3 w-3" aria-hidden="true" />
                  <time dateTime={todayKey(dueDate)}>{dueText}</time>
                  {soon && <span className="font-medium text-text-secondary">({soon})</span>}
                </span>
              )
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}
