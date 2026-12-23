import { useCallback, useLayoutEffect, useRef } from "react";
import { CheckCircle2, Plus } from "lucide-react";
import { Button } from "../ui/button";
import { EmptyState } from "../ui/EmptyState";
import type { Task } from "../../types/database";
import { TaskCard } from "./TaskCard";
import type { TaskCardProps } from "./TaskCard";
import { PAGE_SIZE, type TaskSection } from "./taskGroups";
import { useListFocusHandoff } from "./useListFocusHandoff";

export type TaskListProps = Pick<TaskCardProps,
  "onToggleComplete" | "onEdit" | "onDuplicate" | "onDelete" | "onFocus" | "onAssignCategory" | "onPinToday" | "compact"> & {
  /** Every card on screen, `extra` included. */
  tasks: Task[];
  sections: TaskSection[];
  /** How many tasks match, listed or not. */
  total: number;
  onShowMore: (limit: number) => void;
  /** The opened task when it is not among the listed rows, shown above them. */
  extra?: Task | undefined;
  extraHidden: boolean;
  /** The opened task when a filter keeps it off screen. */
  hiddenTask?: Task | undefined;
  onReveal: (id: string | null) => void;
  /** Set only while selecting tasks for a bulk edit. */
  selection?: ReadonlySet<string> | undefined;
  onToggleSelected: (id: string) => void;
  query: string;
  selectedTaskId: string | null;
  pinnedTodayIds: readonly string[];
  /** A sync failure has its own notice, so the empty state stays out of its way. */
  hasSyncError: boolean;
  onNewTask: (opener: HTMLElement) => void;
  /** Set only while a filter or query is narrowing the list. */
  onClearFilters?: (() => void) | undefined;
};

export function TaskList({ tasks, sections, total, onShowMore, extra, extraHidden, hiddenTask, onReveal, selection, onToggleSelected, query, selectedTaskId, pinnedTodayIds, hasSyncError, onNewTask, onClearFilters, onDelete, ...cardProps }: TaskListProps) {
  // Scrolls the deep-linked (selected) task card into view whenever it is
  // attached to the list — covers both initial navigation and re-appearing
  // after a filter/search change. Stable callback: only fires on attach.
  const handleSelectedCardRef = useCallback((el: HTMLDivElement | null) => {
    el?.scrollIntoView({ block: "nearest" });
  }, []);
  const { containerRef, remember } = useListFocusHandoff(tasks);

  // After "show more", keyboard focus continues at the first of the new rows.
  const listed = sections.reduce((sum, section) => sum + section.tasks.length, 0);
  const focusFromRef = useRef<number | null>(null);
  useLayoutEffect(() => {
    const from = focusFromRef.current;
    if (from === null) return;
    focusFromRef.current = null;
    containerRef.current?.querySelectorAll<HTMLElement>("[data-task-list] [data-task-action=\"toggle\"]")[from]?.focus();
  }, [listed, containerRef]);
  const showMore = (limit: number) => {
    focusFromRef.current = listed;
    onShowMore(limit);
  };

  const card = (task: Task, titleAs: "h2" | "h3") => {
    const isSelected = selectedTaskId != null && task.id === selectedTaskId;
    return (
      <div key={task.id} className={selection ? "flex items-start gap-1" : undefined}>
        {selection && (
          <label className="flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center">
            <input
              type="checkbox"
              className="h-5 w-5 cursor-pointer focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
              checked={selection.has(task.id)}
              onChange={() => onToggleSelected(task.id)}
              aria-label={`Select task: ${task.title}`}
            />
          </label>
        )}
        <div
          data-task-id={task.id}
          ref={isSelected ? handleSelectedCardRef : undefined}
          className={isSelected ? "min-w-0 flex-1 rounded-surface ring-2 ring-primary-500" : "min-w-0 flex-1"}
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
      </div>
    );
  };

  const content = () => {
    if (total === 0) return hasSyncError ? null : (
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

    return (
      <div className="space-y-6" data-task-list>
        {sections.map(({ label, count, tasks: rows }) => label ? (
          <section key={label} aria-label={label} className="space-y-3">
            <h2 className="font-serif text-body-lg font-semibold text-text-primary">
              {label} <span className="font-mono text-small font-normal text-text-tertiary">({count})</span>
            </h2>
            {rows.map((task) => card(task, "h3"))}
          </section>
        ) : (
          <div key="" className="space-y-3">{rows.map((task) => card(task, "h2"))}</div>
        ))}
        {listed < total && (
          <div className="flex flex-wrap items-center justify-center gap-2">
            <p className="w-full text-center text-small text-text-secondary">Showing {listed} of {total} tasks</p>
            <Button type="button" variant="outline" onClick={() => showMore(listed + PAGE_SIZE)}>
              Show {Math.min(PAGE_SIZE, total - listed)} more
            </Button>
            <Button type="button" variant="ghost" onClick={() => showMore(total)}>Show all</Button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div ref={containerRef} onClickCapture={remember} onChangeCapture={remember}>
      {hiddenTask && (
        <div role="status" className="mb-3 flex flex-wrap items-center gap-2 text-small text-text-secondary">
          <span className="min-w-0 wrap-break-word">“{hiddenTask.title}” is hidden by your filters.</span>
          <Button type="button" size="sm" variant="outline" onClick={() => onReveal(hiddenTask.id)}>Reveal selected task</Button>
        </div>
      )}
      {extra && (
        <div className="mb-6 space-y-2">
          <p className="flex flex-wrap items-center gap-2 text-small text-text-secondary">
            {extraHidden ? "Opened task, outside your filters" : "Opened task, further down the list"}
            {extraHidden && <Button type="button" size="sm" variant="ghost" onClick={() => onReveal(null)}>Hide again</Button>}
          </p>
          {card(extra, "h2")}
        </div>
      )}
      {content()}
    </div>
  );
}
