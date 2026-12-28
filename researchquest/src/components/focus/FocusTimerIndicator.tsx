import { useEffect, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useFocusTimerStore, remainingSecondsForRun } from "../../store/focusTimerStore";
import { useLibraryStore } from "../../store/libraryStore";
import { useTasksStore } from "../../store/tasksStore";
import { useShellStore } from "../../store/shellStore";
import { navigateToView } from "../../lib/softNavigation";
import { warmupAudio } from "../../utils/alerts";
import { currentFocusAccountId, extractNoteSummary, formatTime, FOCUS_TIMER_STORAGE_KEY } from "./focusUtils";
import { claimFocusLease, isFocusLeaseHeldByOtherTab } from "./focusTabLease";

// The mounted Focus workspace still owns recording, completion and the lease.
// The shell is only a view/controller of that same run; never start a new one.
export default function FocusTimerIndicator() {
  const run = useFocusTimerStore(useShallow(({ status, deadlineMs, remainingSec, pausedAtMs, runId, selectedTarget, hideSeconds }) =>
    ({ status, deadlineMs, remainingSec, pausedAtMs, runId, selectedTarget, hideSeconds })));
  const owner = useShellStore(state => state.user?.id);
  const target = run.selectedTarget;
  const item = useLibraryStore(state => target?.type === "note"
    ? state.notes.find(note => note.id === target.id)
    : target?.type === "paper" ? state.papers.find(paper => paper.id === target.id) : undefined);
  const task = useTasksStore(state => target?.type === "task" ? state.tasks.find(task => task.id === target.id) : undefined);
  const title = target?.type === "note" && item && "markdown_body" in item ? extractNoteSummary(item)
    : item?.title ?? task?.title ?? target?.title;
  const active = run.status === "running" || run.status === "paused";
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return;
    const tick = () => setNow(Date.now());
    tick();
    const interval = window.setInterval(tick, 500);
    window.addEventListener("storage", tick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("storage", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [active, run.runId]);

  // Read the current shared record at the action boundary as well as paint:
  // another document may have written before its storage event is delivered.
  const isCurrentRun = (snapshot = run) => {
    if (!owner || currentFocusAccountId() !== owner) return false;
    let raw: string | null;
    try {
      raw = window.localStorage.getItem(FOCUS_TIMER_STORAGE_KEY);
    } catch {
      // A storage-disabled document still owns its in-memory run.
      return true;
    }
    // A successful read of a removed record must not resurrect a cleared run.
    if (!raw) return false;
    try {
      const saved = JSON.parse(raw)?.state;
      return !!saved && (!saved.ownerId || saved.ownerId === owner) &&
        saved.runId === snapshot.runId && saved.status === snapshot.status &&
        saved.deadlineMs === snapshot.deadlineMs && saved.remainingSec === snapshot.remainingSec &&
        (saved.pausedAtMs ?? null) === snapshot.pausedAtMs &&
        saved.selectedTarget?.type === snapshot.selectedTarget?.type &&
        saved.selectedTarget?.id === snapshot.selectedTarget?.id;
    } catch { return false; }
  };

  if (!active || !target || !isCurrentRun()) return null;
  const remaining = remainingSecondsForRun(run, Math.max(now, Date.now()));
  const following = isFocusLeaseHeldByOtherTab();
  const running = run.status === "running";
  const unavailable = !running && target.type !== "freeform" && !item && !task;
  const blocked = following || remaining <= 0 || unavailable;
  const toggle = () => {
    const current = useFocusTimerStore.getState();
    if (blocked || isFocusLeaseHeldByOtherTab() || !isCurrentRun(current) ||
        current.runId !== run.runId || current.status !== run.status ||
        current.selectedTarget !== target || current.deadlineMs !== run.deadlineMs ||
        current.remainingSec !== run.remainingSec || current.pausedAtMs !== run.pausedAtMs || remainingSecondsForRun(current) <= 0) return;
    if (running) current.pause();
    else {
      warmupAudio();
      claimFocusLease(current.runId);
      current.resume();
    }
  };
  return (
    <section aria-label="Active Focus session" className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-border-subtle bg-bg-surface px-4 py-1 text-small">
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium" title={title}>{title || (target.type === "freeform" ? "Free focus" : `Focus · ${target.type}`)}</div>
        <span className="text-caption text-text-secondary">{following ? "Running in another tab" : running ? "Focus running" : "Focus paused"}</span>
      </div>
      <span aria-label="Time remaining" className="shrink-0 font-mono tabular-nums">{run.hideSeconds ? `${Math.ceil(remaining / 60)} min` : formatTime(remaining)}</span>
      <button type="button" aria-disabled={blocked} onClick={toggle} className="min-h-11 shrink-0 rounded-control px-2 font-medium text-primary-500 aria-disabled:opacity-50 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus">{running ? "Pause focus" : "Continue focus"}</button>
      <button type="button" onClick={() => navigateToView("focus")} className="min-h-11 shrink-0 rounded-control px-2 text-text-secondary underline focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus">Open Focus</button>
    </section>
  );
}
