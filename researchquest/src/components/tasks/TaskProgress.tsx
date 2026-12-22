import { useMemo } from "react";
import type { Task } from "../../types/database";

export function TaskProgress({ tasks }: { tasks: readonly Task[] }) {
  const totalCount = tasks.length;
  const completedCount = useMemo(() => tasks.reduce((n, t) => n + (t.completed ? 1 : 0), 0), [tasks]);
  if (totalCount === 0) return null;
  const progressPercentage = Math.round((completedCount / totalCount) * 100);

  return (
    <div className="mb-4" aria-label="Task completion progress">
      <div className="mb-2 flex items-center justify-between gap-4">
        <span className="text-small text-text-secondary">
          {completedCount} of {totalCount} tasks completed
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
    </div>
  );
}
