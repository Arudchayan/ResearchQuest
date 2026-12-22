import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { CheckSquare, ChevronDown, ChevronUp, GripVertical, Plus, Target, X } from "lucide-react";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";
import { completionToastId, useTasks } from "../../hooks/useTasks";
import { navigateToView } from "../../lib/softNavigation";
import { useTasksStore } from "../../store/tasksStore";
import { useShellStore } from "../../store/shellStore";
import {
  isLocalDueToday,
  resolveCompletedToday,
  resolveTodayTasks,
  rollDay,
  useTodayPlanStore,
} from "../../store/todayPlanStore";
import { formatDateLabel, todayKey } from "../../utils/time";
import type { Task } from "../../types/database";
import { isOverdue } from "../tasks/TaskCard";
import { useLocalDayKey } from "../../hooks/useLocalDayKey";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { ListSkeleton } from "../ui/Skeleton";
import { OnboardingGuide } from "../layout/OnboardingGuide";
import { SyncErrorNotice } from "../layout/SyncErrorNotice";

const OVERDUE_PREVIEW_LIMIT = 5;
const UNDO_WINDOW_MS = 8000;

function todayDraftKey(userId: string): string {
  return `researchquest-today-draft:${encodeURIComponent(userId)}`;
}

function readTodayDraft(userId: string | undefined): string {
  try {
    return (userId && localStorage.getItem(todayDraftKey(userId))) || "";
  } catch {
    return "";
  }
}

function writeTodayDraft(userId: string | undefined, value: string, expected?: string) {
  try {
    if (userId) {
      const key = todayDraftKey(userId);
      if (expected !== undefined && (localStorage.getItem(key) ?? "") !== expected) return;
      if (value) localStorage.setItem(key, value);
      else localStorage.removeItem(key);
    }
  } catch {
    // Storage may be unavailable; the draft is disposable.
  }
}

export function TodayPlan({ tasksLoading }: { tasksLoading: boolean }) {
  const userId = useShellStore((state) => state.user?.id);
  const tasksSyncError = useShellStore((state) => state.dataSyncErrors?.tasks ?? null);
  const tasks = useTasksStore((state) => state.tasks);
  const setSelectedTask = useTasksStore((state) => state.setSelectedTask);
  const { createTask, completeTask, updateTask } = useTasks(userId, { owner: false });
  const { dayKey, orderedIds, displayOrder, carry, pin, unpin, dismissCarry, setDisplayOrder, setPendingFocusTaskId } = useTodayPlanStore(
    useShallow((state) => ({
      carry: state.carry,
      dismissCarry: state.dismissCarry,
      dayKey: state.dayKey,
      orderedIds: state.orderedIds,
      displayOrder: state.displayOrder,
      pin: state.pin,
      unpin: state.unpin,
      setDisplayOrder: state.setDisplayOrder,
      setPendingFocusTaskId: state.setPendingFocusTaskId,
    })),
  );
  // Account-scoped disposable draft, restored after reload or navigation.
  const [draftState, setDraftState] = useState(() => ({
    userId,
    value: readTodayDraft(userId),
  }));
  const revision = draftState.userId === userId ? draftState.value : readTodayDraft(userId);
  // Drafts from before revision tracking were plain single-line text.
  const draft = revision.slice(revision.indexOf("\n") + 1);
  const [submitting, setSubmitting] = useState(false);
  // Off: capture for today only, leaving the task undated so it cannot go overdue.
  const [dueToday, setDueToday] = useState(true);
  const [announcement, setAnnouncement] = useState("");
  const pendingMoveFocus = useRef<{ id: string; direction: "up" | "down" } | null>(null);
  const moveButtons = useRef(new Map<string, HTMLButtonElement>());
  // Re-evaluate date-driven eligibility when the local calendar day changes.
  const localDay = useLocalDayKey();

  const updateDraft = useCallback(
    (value: string) => {
      const next = value ? `${crypto.randomUUID()}\n${value}` : "";
      setDraftState({ userId, value: next });
      // Clearing this input discards only the revision this tab displayed.
      writeTodayDraft(userId, next, next ? undefined : revision);
    },
    [revision, userId],
  );

  const todayTasks = useMemo(
    () => resolveTodayTasks(tasks, { dayKey, orderedIds, displayOrder }),
    [tasks, dayKey, orderedIds, displayOrder, localDay],
  );
  const completedTasks = useMemo(
    () => resolveCompletedToday(tasks, { dayKey, orderedIds, displayOrder }),
    [tasks, dayKey, orderedIds, displayOrder, localDay],
  );
  // Earlier unfinished pins that are not already on today's list.
  const carryTasks = useMemo(() => {
    const ids = new Set(rollDay({ dayKey, orderedIds, displayOrder, carry }).carry);
    const listed = new Set(todayTasks.map(({ id }) => id));
    return tasks.filter((task) => !task.completed && ids.has(task.id) && !listed.has(task.id));
  }, [tasks, dayKey, orderedIds, displayOrder, carry, todayTasks]);
  const pinnedIds = useMemo(() => new Set(orderedIds), [orderedIds]);

  const overdueTasks = useMemo(
    () =>
      tasks.filter(
        (task) => !task.completed && isOverdue(task.due_date),
      ),
    [tasks, localDay],
  );

  const handleAdd = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      const title = draft.trim();
      if (!title || submitting) return;
      setSubmitting(true);
      try {
        const created = await createTask({
          title,
          due_date: dueToday ? todayKey() : undefined,
          priority: "medium",
        });
        if (created) {
          pin(created.id);
          writeTodayDraft(userId, "", revision);
          setDraftState((current) => current.userId === userId && current.value === revision
            ? { userId, value: "" } : current);
        }
      } finally {
        setSubmitting(false);
      }
    },
    [createTask, draft, dueToday, pin, revision, submitting, userId],
  );

  const moveTask = (from: number, to: number) => {
    const task = todayTasks[from];
    if (!task || from === to || to < 0 || to >= todayTasks.length) return;
    const ids = todayTasks.map(({ id }) => id);
    ids.splice(from, 1);
    ids.splice(to, 0, task.id);
    setDisplayOrder(ids);
    pendingMoveFocus.current = { id: task.id, direction: to < from ? "up" : "down" };
    setAnnouncement(`Moved ${task.title} to position ${to + 1} of ${todayTasks.length}`);
  };

  // Keep keyboard focus on an enabled move control for the moved task.
  useEffect(() => {
    const pending = pendingMoveFocus.current;
    if (!pending) return;
    pendingMoveFocus.current = null;
    const preferred = moveButtons.current.get(`${pending.id}:${pending.direction}`);
    const other = moveButtons.current.get(
      `${pending.id}:${pending.direction === "up" ? "down" : "up"}`,
    );
    (preferred && !preferred.disabled ? preferred : other)?.focus();
  }, [todayTasks]);

  const handleUnpin = (task: Task) => {
    unpin(task.id);
    setAnnouncement(
      isLocalDueToday(task.due_date)
        ? `Unpinned ${task.title}. It stays on Today because it is due today.`
        : `Unpinned ${task.title}. Removed from Today.`,
    );
  };

  const reopenTask = (taskId: string) => {
    // completeTask toggles, so only call it while the task is still completed.
    if (useTasksStore.getState().tasks.find((task) => task.id === taskId)?.completed) {
      void completeTask(taskId);
    }
  };

  const handleComplete = (task: Task) => {
    // Pin and order are kept: completed rows are hidden, and undo brings the
    // same task back to the same slot.
    setDisplayOrder(todayTasks.map(({ id }) => id));
    void completeTask(task.id).then((ok) => {
      if (!ok) return;
      toast.success(`Completed “${task.title}”`, {
        id: completionToastId(task.id),
        duration: UNDO_WINDOW_MS,
        action: { label: "Undo", onClick: () => reopenTask(task.id) },
      });
    });
  };

  // The next calendar day; re-read when the local day changes.
  const tomorrow = useMemo(() => {
    const now = new Date();
    return todayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
  }, [localDay]);

  const moveToTomorrow = (task: Task) => {
    // A date-only value comes back as UTC midnight; restore that calendar day,
    // not the local day of the instant.
    const original = task.due_date?.replace(/T00:00:00(\.0+)?(Z|\+00(:00)?)$/, "");
    const label = formatDateLabel(tomorrow);
    void updateTask(task.id, { due_date: tomorrow }).then((ok) => {
      if (!ok) return;
      setAnnouncement(`Moved ${task.title} to tomorrow, ${label}`);
      toast.success(`Moved “${task.title}” to tomorrow (${label})`, {
        id: `task-rescheduled-${task.id}`,
        duration: UNDO_WINDOW_MS,
        action: { label: "Undo", onClick: () => void updateTask(task.id, { due_date: original }) },
      });
    });
  };

  const handleStartFocus = useCallback(
    (taskId: string) => {
      const task = tasks.find((item) => item.id === taskId);
      if (!task) return;
      setSelectedTask(task);
      setPendingFocusTaskId(taskId);
      navigateToView("focus");
    },
    [setPendingFocusTaskId, setSelectedTask, tasks],
  );

  const handleOpenTask = useCallback(
    (taskId: string) => {
      const task = tasks.find((item) => item.id === taskId);
      if (task) setSelectedTask(task);
      navigateToView("tasks", `/tasks/${taskId}`);
    },
    [setSelectedTask, tasks],
  );

  return (
    <section aria-labelledby="today-heading">
      <Card className="p-5">
        <span className="font-mono text-caption text-text-tertiary">
          01 · TODAY
        </span>
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-border-subtle pb-2">
          <h2
            id="today-heading"
            tabIndex={-1}
            className="font-serif text-body-lg font-bold text-text-primary"
          >
            Today
          </h2>
          <p className="text-small text-text-secondary">
            The list you will work through today
          </p>
        </div>

        <SyncErrorNotice error={tasksSyncError} className="mb-4" />

        <div className="mb-4 empty:hidden">
          <OnboardingGuide variant="contextual" view="dashboard" placement="inline" />
        </div>

        <form onSubmit={handleAdd} className="mb-2 flex flex-wrap gap-x-2">
          <label htmlFor="today-add-title" className="sr-only">
            Add what you will do today
          </label>
          <input
            id="today-add-title"
            value={draft}
            onChange={(event) => updateDraft(event.target.value)}
            placeholder="Gym, CS homework, read a paper…"
            className="min-h-11 min-w-0 flex-1 rounded-sm border border-border-moderate bg-bg-base px-3 text-small text-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
          />
          <Button type="submit" disabled={submitting || !draft.trim()}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add
          </Button>
          <label className="inline-flex min-h-11 w-full cursor-pointer items-center gap-2 text-small text-text-secondary">
            <input
              type="checkbox"
              checked={dueToday}
              onChange={(event) => setDueToday(event.target.checked)}
              className="h-4 w-4 accent-(--primary-500)"
            />
            Set due date to today
          </label>
        </form>

        <p className="sr-only" aria-live="polite">
          {announcement}
        </p>

        {carryTasks.length > 0 && (
          <details className="mb-3 rounded-sm border border-border-subtle px-3">
            <summary className="min-h-11 cursor-pointer py-3 text-small text-text-secondary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus">
              Unfinished from an earlier day ({carryTasks.length})
            </summary>
            <ul className="space-y-1">
              {carryTasks.map((task) => (
                <li key={task.id} className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate text-small text-text-primary">{task.title}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      pin(task.id);
                      setAnnouncement(`Added ${task.title} to Today`);
                    }}
                    aria-label={`Add ${task.title} to Today`}
                    className="shrink-0"
                  >
                    Add to Today
                  </Button>
                </li>
              ))}
            </ul>
            <Button type="button" variant="ghost" size="sm" onClick={dismissCarry} className="my-2">
              Dismiss the rest
            </Button>
          </details>
        )}

        {todayTasks.length === 0 ? (
          tasksLoading ? (
            <ListSkeleton count={3} itemType="task" />
          ) : !tasksSyncError && (completedTasks.length > 0 ? (
            <p className="text-small font-medium text-text-primary">
              Today&apos;s plan is finished. Add more if you like.
            </p>
          ) : (
            <p className="text-small text-text-tertiary">
              Add what you&apos;ll do today. Due-today tasks land here
              automatically.
            </p>
          ))
        ) : (
          <ol className="space-y-2">
            {todayTasks.map((task, index) => (
              <li
                key={task.id}
                onDragOver={(event) => {
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  const sourceId = event.dataTransfer.getData("text/plain");
                  moveTask(todayTasks.findIndex(({ id }) => id === sourceId), index);
                }}
                className="flex flex-wrap items-center gap-2 p-2 hover:bg-bg-elevated"
              >
                <span
                  role="img"
                  aria-label={`Drag to reorder: ${task.title}`}
                  title="Drag to reorder"
                  draggable
                  onDragStart={(event) => {
                    event.dataTransfer.setData("text/plain", task.id);
                    event.dataTransfer.effectAllowed = "move";
                    const row = event.currentTarget.closest("li");
                    if (row) event.dataTransfer.setDragImage(row, 0, 0);
                  }}
                  className="inline-flex shrink-0 cursor-grab touch-none items-center text-text-tertiary hover:text-text-primary"
                >
                  <GripVertical className="h-4 w-4" aria-hidden="true" />
                </span>
                <label className="inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center">
                  <input
                    type="checkbox"
                    checked={task.completed}
                    aria-label={`Mark complete: ${task.title}`}
                    onChange={() => handleComplete(task)}
                    className="h-4 w-4 accent-(--primary-500)"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => handleOpenTask(task.id)}
                  aria-label={`Open task: ${task.title}`}
                  className="min-w-0 flex-1 truncate text-left text-small font-medium text-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
                >
                  {task.title}
                </button>
                {/* Narrow screens: actions take their own line so the title keeps its width. */}
                <div className="ml-auto flex items-center gap-2 max-sm:w-full max-sm:justify-end">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => handleStartFocus(task.id)}
                    aria-label={`Open in Focus: ${task.title}`}
                    title="Open in Focus Studio. The timer starts when you press Start focus there."
                    className="shrink-0"
                  >
                    <Target className="h-4 w-4" aria-hidden="true" />
                    Open in Focus
                  </Button>
                  {pinnedIds.has(task.id) && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => handleUnpin(task)}
                      aria-label={`Unpin ${task.title}`}
                      title={
                        isLocalDueToday(task.due_date)
                          ? "Unpin. This task is due today, so it stays on Today until it is done or rescheduled."
                          : "Unpin from Today. The task itself is kept."
                      }
                      className="shrink-0"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                      Unpin
                    </Button>
                  )}
                  <div className="flex shrink-0 flex-col">
                    <button
                      type="button"
                      ref={(node) => {
                        const key = `${task.id}:up`;
                        if (node) moveButtons.current.set(key, node);
                        else moveButtons.current.delete(key);
                      }}
                      aria-label={`Move ${task.title} up`}
                      disabled={index === 0}
                      onClick={() => moveTask(index, index - 1)}
                      className="inline-flex min-h-6 min-w-8 items-center justify-center text-text-tertiary hover:text-text-primary disabled:opacity-40 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus"
                    >
                      <ChevronUp className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      ref={(node) => {
                        const key = `${task.id}:down`;
                        if (node) moveButtons.current.set(key, node);
                        else moveButtons.current.delete(key);
                      }}
                      aria-label={`Move ${task.title} down`}
                      disabled={index === todayTasks.length - 1}
                      onClick={() => moveTask(index, index + 1)}
                      className="inline-flex min-h-6 min-w-8 items-center justify-center text-text-tertiary hover:text-text-primary disabled:opacity-40 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus"
                    >
                      <ChevronDown className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ol>
        )}

        {completedTasks.length > 0 && (
          <details className="mt-3">
            <summary className="min-h-11 cursor-pointer py-3 text-small text-text-secondary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus">
              Completed today ({completedTasks.length})
            </summary>
            <ul className="space-y-1">
              {completedTasks.map((task) => (
                <li key={task.id} className="flex items-center justify-between gap-2 px-2">
                  <span className="min-w-0 truncate text-small text-text-tertiary line-through">
                    {task.title}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => reopenTask(task.id)}
                    aria-label={`Reopen ${task.title}`}
                    className="shrink-0"
                  >
                    Reopen
                  </Button>
                </li>
              ))}
            </ul>
          </details>
        )}

        {overdueTasks.length > 0 && (
          <div className="mt-6 border-t border-border-subtle pt-4">
            <h3 className="mb-2 font-mono text-caption uppercase tracking-wider text-text-tertiary">
              Needs attention ({overdueTasks.length})
            </h3>
            <ul className="space-y-1">
              {overdueTasks.slice(0, OVERDUE_PREVIEW_LIMIT).map((task) => (
                <li key={task.id} className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleOpenTask(task.id)}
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
                    <Badge variant="destructive" className="shrink-0 font-mono">
                      Overdue
                    </Badge>
                  </button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => moveToTomorrow(task)}
                    aria-label={`Move ${task.title} to tomorrow, ${formatDateLabel(tomorrow)}`}
                    title={`Due ${formatDateLabel(tomorrow)}`}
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
              View all {overdueTasks.length} overdue tasks
            </Button>
          </div>
        )}
      </Card>
    </section>
  );
}
