import { useHasOlder } from "../../store/libraryPagingStore";
import type { Task } from "../../types/database";

const completedIn = (tasks: readonly Task[]) => tasks.reduce((n, t) => n + (t.completed ? 1 : 0), 0);

/** Overall completion, plus the same figure for the visible tasks while filters narrow the list. */
export function TaskProgress({ tasks, visible, filtered }: {
  tasks: readonly Task[];
  visible: readonly Task[];
  filtered: boolean;
}) {
  const partial = useHasOlder("tasks");
  const totalCount = tasks.length;
  if (totalCount === 0) return null;
  const completedCount = completedIn(tasks);
  const progressPercentage = Math.round((completedCount / totalCount) * 100);

  return (
    <div className="mb-4">
      {partial ? (
        // Older completed tasks are not loaded, so a percentage would be wrong.
        <p className="text-small text-text-secondary">
          Overall: {totalCount - completedCount} open, at least {completedCount} completed
        </p>
      ) : (
        <>
          <div className="mb-2 flex items-center justify-between gap-4">
            <span className="text-small text-text-secondary">
              Overall: {completedCount} of {totalCount} tasks completed
            </span>
            <span className="font-mono text-small font-semibold tabular-nums text-primary-500">
              {progressPercentage}%
            </span>
          </div>
          <div
            className="h-2 overflow-hidden rounded-full border border-border-subtle bg-bg-elevated"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progressPercentage}
            aria-label="Task completion progress"
          >
            <div
              className="h-full bg-primary-500"
              style={{ width: `${progressPercentage}%` }}
            />
          </div>
        </>
      )}
      {filtered && (
        <p className="mt-2 text-small text-text-secondary">
          Shown by filters: {completedIn(visible)} of {visible.length} tasks completed
        </p>
      )}
    </div>
  );
}
