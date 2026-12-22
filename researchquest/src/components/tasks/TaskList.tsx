import { useCallback } from "react";
import { CheckCircle2, Plus } from "lucide-react";
import { Button } from "../ui/button";
import { EmptyState } from "../ui/EmptyState";
import type { Task } from "../../types/database";
import { TaskCard } from "./TaskCard";
import type { TaskCardProps } from "./TaskCard";

export type TaskListProps = Pick<TaskCardProps,
  "onToggleComplete" | "onEdit" | "onDelete" | "onFocus" | "onAssignCategory" | "onPinToday" | "compact"> & {
  tasks: Task[];
  query: string;
  selectedTaskId: string | null;
  pinnedTodayIds: readonly string[];
  /** A sync failure has its own notice, so the empty state stays out of its way. */
  hasSyncError: boolean;
  onNewTask: (opener: HTMLElement) => void;
  /** Set only while a filter or query is narrowing the list. */
  onClearFilters?: (() => void) | undefined;
};

export function TaskList({ tasks, query, selectedTaskId, pinnedTodayIds, hasSyncError, onNewTask, onClearFilters, onDelete, ...cardProps }: TaskListProps) {
  // Scrolls the deep-linked (selected) task card into view whenever it is
  // attached to the list — covers both initial navigation and re-appearing
  // after a filter/search change. Stable callback: only fires on attach.
  const handleSelectedCardRef = useCallback((el: HTMLDivElement | null) => {
    el?.scrollIntoView({ block: "nearest" });
  }, []);

  if (tasks.length === 0) {
    if (hasSyncError) return null;
    return (
      <EmptyState
        className="min-h-64 py-16"
        icon={<CheckCircle2 className="h-6 w-6" />}
        title={query ? "No matches found" : "No tasks match your filters"}
        description={
          query
            ? "Try a different keyword or clear your search."
            : "Create a new task or adjust filters to see more items."
        }
        action={
          <>
            {onClearFilters && (
              <Button type="button" onClick={onClearFilters}>Clear filters</Button>
            )}
            <Button type="button" variant={onClearFilters ? "outline" : "default"} onClick={(event) => onNewTask(event.currentTarget)}>
              <Plus aria-hidden="true" />
              New Task
            </Button>
          </>
        }
      />
    );
  }

  return (
    <div className="space-y-3">
      {tasks.map((task) => {
        const isSelected = selectedTaskId != null && task.id === selectedTaskId;
        return (
          <div
            key={task.id}
            ref={isSelected ? handleSelectedCardRef : undefined}
            className={isSelected ? "rounded-surface ring-2 ring-primary-500" : undefined}
          >
            <TaskCard
              {...cardProps}
              task={task}
              onDelete={() => onDelete(task.id)}
              pinnedToday={pinnedTodayIds.includes(task.id)}
              highlightQuery={query}
            />
          </div>
        );
      })}
    </div>
  );
}
