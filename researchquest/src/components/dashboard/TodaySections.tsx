// Secondary parts of the Today card. TodayPlan owns the data and actions.
import { CheckSquare } from "lucide-react";
import { navigateToView } from "../../lib/softNavigation";
import type { Task } from "../../types/database";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/button";

const OVERDUE_PREVIEW_LIMIT = 5;
const SUMMARY_CLASS =
  "min-h-11 cursor-pointer py-3 text-small text-text-secondary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus";

/** Opt-in review of unfinished pins from an earlier day. */
export function CarryReview({ tasks, onAdd, onDismiss }: {
  tasks: Task[];
  onAdd: (task: Task) => void;
  onDismiss: () => void;
}) {
  if (tasks.length === 0) return null;
  return (
    <details className="mb-3 rounded-sm border border-border-subtle px-3">
      <summary className={SUMMARY_CLASS}>
        Unfinished from an earlier day ({tasks.length})
      </summary>
      <ul className="space-y-1">
        {tasks.map((task) => (
          <li key={task.id} className="flex items-center justify-between gap-2">
            <span className="min-w-0 break-words text-small text-text-primary">{task.title}</span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onAdd(task)}
              aria-label={`Add ${task.title} to Today`}
              className="shrink-0"
            >
              Add to Today
            </Button>
          </li>
        ))}
      </ul>
      <Button type="button" variant="ghost" size="sm" onClick={onDismiss} className="my-2">
        Dismiss the rest
      </Button>
    </details>
  );
}

export function CompletedToday({ tasks, onReopen }: {
  tasks: Task[];
  onReopen: (taskId: string) => void;
}) {
  if (tasks.length === 0) return null;
  return (
    <details className="mt-3">
      <summary className={SUMMARY_CLASS}>
        Completed today ({tasks.length})
      </summary>
      <ul className="space-y-1">
        {tasks.map((task) => (
          <li key={task.id} className="flex items-center justify-between gap-2 px-2">
            <span className="min-w-0 truncate text-small text-text-tertiary line-through">
              {task.title}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onReopen(task.id)}
              aria-label={`Reopen ${task.title}`}
              className="shrink-0"
            >
              Reopen
            </Button>
          </li>
        ))}
      </ul>
    </details>
  );
}

export function NeedsAttention({ tasks, tomorrowLabel, onOpen, onMoveToTomorrow }: {
  tasks: Task[];
  tomorrowLabel: string;
  onOpen: (taskId: string) => void;
  onMoveToTomorrow: (task: Task) => void;
}) {
  if (tasks.length === 0) return null;
  return (
    <div className="mt-6 border-t border-border-subtle pt-4">
      <h3 className="mb-2 tabular-nums text-caption text-text-tertiary">
        Needs attention ({tasks.length})
      </h3>
      <ul className="space-y-1">
        {tasks.slice(0, OVERDUE_PREVIEW_LIMIT).map((task) => (
          <li key={task.id} className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onOpen(task.id)}
              aria-label={`Open overdue task: ${task.title}`}
              className="flex min-w-0 flex-1 items-center justify-between gap-3 p-2 text-left hover:bg-bg-elevated focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
            >
              <span className="flex min-w-0 items-center gap-2">
                <CheckSquare
                  className="h-4 w-4 shrink-0 text-text-tertiary"
                  aria-hidden="true"
                />
                <span className="truncate text-small text-text-primary">
                  {task.title}
                </span>
              </span>
              <Badge variant="destructive" className="shrink-0 tabular-nums max-sm:hidden">
                Overdue
              </Badge>
            </button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onMoveToTomorrow(task)}
              aria-label={`Move ${task.title} to tomorrow, ${tomorrowLabel}`}
              title={`Due ${tomorrowLabel}`}
              className="min-h-11 shrink-0"
            >
              Tomorrow
            </Button>
          </li>
        ))}
      </ul>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => navigateToView("tasks", "/tasks?filter=overdue")}
        className="mt-2"
      >
        {tasks.length === 1 ? "View the overdue task" : `View all ${tasks.length} overdue tasks`}
      </Button>
    </div>
  );
}
