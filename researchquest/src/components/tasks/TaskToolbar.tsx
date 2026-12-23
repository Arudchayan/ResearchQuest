import { useMemo, useRef } from "react";
import { Search as SearchIcon, X } from "lucide-react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { atlasCourseLabel } from "./savedLessonLink";
import type { TaskFilters } from "./taskFilters";
import type { TaskGrouping } from "./taskGroups";
import { projectLabel, projectOptionLabels } from "./taskProjects";
import { CATEGORIES, INBOX_FILTER, PRIORITIES } from "./taskTypes";
import type { CategoryFilter, SortOption, TaskFilter } from "./taskTypes";

export const SELECT = "min-h-11 rounded-control border border-border-moderate bg-bg-base px-3 py-2 text-small text-text-primary focus:outline-hidden focus:ring-2 focus:ring-focus md:min-h-0";

function DueFilter({ filters, onChange }: Pick<TaskToolbarProps, "filters" | "onChange">) {
  return (
    <>
      <select
        aria-label="Filter by due date"
        value={filters.due}
        onChange={(e) => onChange({ due: e.target.value as TaskFilters["due"] })}
        className={SELECT}
      >
        <option value="any">Any due date</option>
        <option value="none">No due date</option>
        <option value="range">Due between…</option>
      </select>
      {filters.due === "range" && ([["dueFrom", "Due from"], ["dueTo", "Due to"]] as const).map(([field, label]) => (
        <label key={field} className="flex items-center gap-2 text-small text-text-tertiary">
          {label}
          <input type="date" value={filters[field]} onChange={(e) => onChange({ [field]: e.target.value })} className={SELECT} />
        </label>
      ))}
    </>
  );
}

interface TaskToolbarProps {
  filters: TaskFilters;
  onChange: (patch: Partial<TaskFilters>) => void;
  projectIds: string[];
  projectNames: ReadonlyMap<string, string>;
  courseCounts: ReadonlyArray<readonly [string, number]>;
  sort: SortOption;
  onSortChange: (sort: SortOption) => void;
  groupBy: TaskGrouping;
  onGroupByChange: (groupBy: TaskGrouping) => void;
  compact: boolean;
  onCompactChange: (compact: boolean) => void;
  /** Set only when something differs from the default view. */
  onReset?: (() => void) | undefined;
}

export function TaskToolbar({ filters, onChange, projectIds, projectNames, courseCounts, sort, onSortChange, groupBy, onGroupByChange, compact, onCompactChange, onReset }: TaskToolbarProps) {
  const searchInputRef = useRef<HTMLInputElement>(null);
  const optionLabels = useMemo(() => projectOptionLabels(projectNames), [projectNames]);
  // A remembered choice that no task uses now stays listed, so the control never misreports it.
  const projects = filters.project === "all" || projectIds.includes(filters.project) ? projectIds : [...projectIds, filters.project];
  const courses = filters.course === "all" || courseCounts.some(([slug]) => slug === filters.course)
    ? courseCounts : [...courseCounts, [filters.course, 0] as const];
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2" aria-label="Task status filters">
        {(["all", "pending", "completed", "overdue"] as TaskFilter[]).map(
          (f) => (
            <Button
              key={f}
              type="button"
              size="sm"
              variant={filters.status === f ? "default" : "secondary"}
              onClick={() => onChange({ status: f })}
              aria-pressed={filters.status === f}
              className="min-w-11 text-small capitalize md:min-h-10"
            >
              {f}
            </Button>
          ),
        )}
        <div role="group" aria-label="Task priority filters" className="flex flex-wrap items-center gap-2 sm:ml-4">
          <span className="text-small text-text-tertiary">Priority</span>
          {PRIORITIES.map((priority) => {
            const active = filters.priorities.includes(priority);
            return (
              <Button
                key={priority}
                type="button"
                size="sm"
                variant={active ? "default" : "outline"}
                aria-pressed={active}
                onClick={() => onChange({
                  priorities: active
                    ? filters.priorities.filter((p) => p !== priority)
                    : [...filters.priorities, priority],
                })}
                className="min-w-11 text-small capitalize md:min-h-10"
              >
                {priority}
              </Button>
            );
          })}
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="task-filter-category" className="sr-only">
            Filter by category
          </label>
          <select
            id="task-filter-category"
            value={filters.category}
            onChange={(e) => onChange({ category: e.target.value as CategoryFilter })}
            className={SELECT}
          >
            <option value="all">All categories</option>
            <option value={INBOX_FILTER}>Inbox</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          {/* Hidden until a task carries a project. */}
          {projects.length > 0 && (
            <>
              <label htmlFor="task-filter-project" className="sr-only">
                Filter by project
              </label>
              <select
                id="task-filter-project"
                value={filters.project}
                onChange={(e) => onChange({ project: e.target.value })}
                className={`${SELECT} max-w-full sm:max-w-56`}
              >
                <option value="all">All projects</option>
                {projects.map((id) => (
                  <option key={id} value={id}>
                    {projectLabel(optionLabels, id)}
                  </option>
                ))}
              </select>
            </>
          )}
          {courses.length > 0 && (
            <>
              <label htmlFor="task-filter-course" className="sr-only">
                Filter by course
              </label>
              <select
                id="task-filter-course"
                value={filters.course}
                onChange={(e) => onChange({ course: e.target.value })}
                className={`${SELECT} max-w-full sm:max-w-56`}
              >
                <option value="all">All courses</option>
                {courses.map(([slug, count]) => (
                  <option key={slug} value={slug}>
                    {atlasCourseLabel(slug)} ({count})
                  </option>
                ))}
              </select>
            </>
          )}
          <DueFilter filters={filters} onChange={onChange} />
        </div>

        <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="relative min-w-0 flex-1 sm:min-w-64">
            <label htmlFor="task-search-input" className="sr-only">
              Search tasks
            </label>
            <SearchIcon
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-tertiary"
              aria-hidden="true"
            />
            <Input
              id="task-search-input"
              ref={searchInputRef}
              type="search"
              value={filters.query}
              onChange={(event) => onChange({ query: event.target.value })}
              placeholder="Search tasks..."
              aria-label="Search tasks"
              className="bg-bg-base pl-10 pr-12 text-small"
            />
            {filters.query && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => {
                  onChange({ query: "" });
                  searchInputRef.current?.focus();
                }}
                className="absolute right-0 top-1/2 -translate-y-1/2 rounded-full text-text-tertiary hover:text-text-primary"
                aria-label="Clear search"
                title="Clear search"
              >
                <X aria-hidden="true" />
              </Button>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <label htmlFor="task-sort" className="text-small text-text-tertiary">
              Sort by
            </label>
            <select
              id="task-sort"
              value={sort}
              onChange={(event) => onSortChange(event.target.value as SortOption)}
              className={SELECT}
            >
              <option value="due_date">Due date</option>
              <option value="priority">Priority</option>
              <option value="recent">Recently added</option>
            </select>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-3">
            <div className="flex shrink-0 items-center gap-2">
              <label htmlFor="task-group" className="text-small text-text-tertiary">
                Group by
              </label>
              <select
                id="task-group"
                value={groupBy}
                onChange={(event) => onGroupByChange(event.target.value as TaskGrouping)}
                className={SELECT}
              >
                <option value="none">Nothing</option>
                <option value="category">Category</option>
                <option value="deadline">Deadline</option>
              </select>
            </div>

            <Button
              type="button"
              size="sm"
              variant={compact ? "secondary" : "outline"}
              onClick={() => onCompactChange(!compact)}
              aria-pressed={compact}
              className="shrink-0 text-small"
            >
              Compact layout
            </Button>
            {onReset && <Button type="button" size="sm" variant="ghost" onClick={onReset} className="text-small">Reset view</Button>}
          </div>
        </div>
      </div>
    </div>
  );
}
