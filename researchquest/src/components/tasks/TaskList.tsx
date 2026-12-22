import { useCallback } from "react";
import { CheckCircle2, Plus } from "lucide-react";
import { Button } from "../ui/button";
import { EmptyState } from "../ui/EmptyState";
import type { Task } from "../../types/database";
import { TaskCard } from "./TaskCard";
import type { TaskCardProps } from "./TaskCard";
import { groupTasks, type TaskGrouping } from "./taskGroups";
import { useListFocusHandoff } from "./useListFocusHandoff";

export type TaskListProps = Pick<TaskCardProps,
  "onToggleComplete" | "onEdit" | "onDuplicate" | "onDelete" | "onFocus" | "onAssignCategory" | "onPinToday" | "compact"> & {
  tasks: Task[];
  groupBy: TaskGrouping;
  query: string;
  selectedTaskId: string | null;
  pinnedTodayIds: readonly string[];
  /** A sync failure has its own notice, so the empty state stays out of its way. */
  hasSyncError: boolean;
  onNewTask: (opener: HTMLElement) => void;
  /** Set only while a filter or query is narrowing the list. */
  onClearFilters?: (() => void) | undefined;
};

export function TaskList({ tasks, groupBy, query, selectedTaskId, pinnedTodayIds, hasSyncError, onNewTask, onClearFilters, onDelete, ...cardProps }: TaskListProps) {
  // Scrolls the deep-linked (selected) task card into view whenever it is
  // attached to the list — covers both initial navigation and re-appearing
  // after a filter/search change. Stable callback: only fires on attach.
  const handleSelectedCardRef = useCallback((el: HTMLDivElement | null) => {
    el?.scrollIntoView({ block: "nearest" });
  }, []);
  const { containerRef, remember } = useListFocusHandoff(tasks);

  const card = (task: Task, titleAs: "h2" | "h3") => {
    const isSelected = selectedTaskId != null && task.id === selectedTaskId;
    return (
      <div
        key={task.id}
        data-task-id={task.id}
        ref={isSelected ? handleSelectedCardRef : undefined}
        className={isSelected ? "rounded-surface ring-2 ring-primary-500" : undefined}
      >
        <TaskCard
          {...cardProps}
          task={task}
          titleAs={titleAs}
          onDelete={() => onDelete(task.id)}
          pinnedToday={pinnedTodayIds.includes(task.id)}
          highlightQuery={query}
        />
      </div>
    );
  };

  const content = () => {
    if (tasks.length === 0) return hasSyncError ? null : (
      <EmptyState
        className="min-h-64 py-16"
        icon={<CheckCircle2 className="h-6 w-6" />}
        title={
          <span tabIndex={-1} data-empty-heading className="outline-focus">
            {query ? "No matches found" : "No tasks match your filters"}
          </span>
        }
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

    if (groupBy === "none") {
      return <div className="space-y-3">{tasks.map((task) => card(task, "h2"))}</div>;
    }

    return (
      <div className="space-y-6">
        {groupTasks(tasks, groupBy).map((group) => (
          <section key={group.label} aria-label={group.label} className="space-y-3">
            <h2 className="font-serif text-body-lg font-semibold text-text-primary">
              {group.label} <span className="font-mono text-small font-normal text-text-tertiary">({group.tasks.length})</span>
            </h2>
            {group.tasks.map((task) => card(task, "h3"))}
          </section>
        ))}
      </div>
    );
  };

  return (
    <div ref={containerRef} onClickCapture={remember} onChangeCapture={remember}>
      {content()}
    </div>
  );
}
