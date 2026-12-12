import { useEffect, useId, useRef, useState } from "react";
import { useGoals } from "../../hooks/useGoals";
import { useUndoDelete } from "../../hooks/useUndoDelete";
import { readLinkedGoalProgress } from "../../lib/researchGoalProgress";
import type { ResearchGoal, ResearchGoalSource } from "../../types/database";
import { prepareResearchGoal, researchGoalDaysRemaining, type ResearchGoalInput } from "../../utils/researchGoals";
import { todayKey } from "../../utils/time";
import { FormDialog } from "../ui/FormDialog";
import { Button } from "../ui/button";

const sourceNames: Record<ResearchGoalSource, string> = {
  manual: "Manual",
  papers_added: "Papers added",
  notes_created: "Notes created",
  focus_minutes: "Focus minutes",
};
const initial: ResearchGoalInput = {
  title: "", description: "", targetDate: "", targetValue: 10, progress: 0, source: "manual",
};

function goalInput(goal: ResearchGoal | null): ResearchGoalInput {
  return goal ? {
    title: goal.title, description: goal.description ?? "", targetDate: goal.target_date ?? "",
    targetValue: goal.target_value, progress: goal.progress, source: goal.progress_source,
  } : initial;
}

function useGoalProgress(goal: ResearchGoal, refresh: number) {
  const source = goal.progress_source;
  const key = JSON.stringify([goal.user_id, goal.id, source, goal.created_at, refresh]);
  const [snapshot, setSnapshot] = useState<{ key: string; value: number | null }>();
  useEffect(() => {
    if (source === "manual") return;
    const controller = new AbortController();
    void readLinkedGoalProgress(goal.user_id, source, goal.created_at, new Date(), controller.signal).then(
      (value) => { if (!controller.signal.aborted) setSnapshot({ key, value }); },
      () => { if (!controller.signal.aborted) setSnapshot({ key, value: null }); },
    );
    return () => controller.abort();
  }, [goal.user_id, goal.created_at, source, key]);
  return source === "manual" ? goal.progress : snapshot?.key === key ? snapshot.value : undefined;
}

function GoalSummary({ goal, refresh }: { goal: ResearchGoal; refresh: number }) {
  const progress = useGoalProgress(goal, refresh);
  const days = researchGoalDaysRemaining(goal.target_date, todayKey());
  return (
    <div className="min-w-0 flex-1 space-y-1">
      <h3 className="break-words font-medium">{goal.title}</h3>
      {goal.description && <p className="break-words text-sm text-text-secondary">{goal.description}</p>}
      <p className="text-sm text-text-secondary">
        {goal.status !== "active" && (goal.status === "completed" ? "Completed · " : "Archived · ")}
        {goal.progress_source === "manual" ? "Manual progress" : `${sourceNames[goal.progress_source]} since goal creation`}
        {days !== null && goal.status === "active" && ` · ${days < 0 ? "Overdue" : days === 0 ? "Due today" : `${days} day${days === 1 ? "" : "s"} left`}`}
      </p>
      <p className="text-sm tabular-nums">
        {progress === undefined ? "Loading progress…" : progress === null ? "Progress unavailable" : `${progress} / ${goal.target_value}`}
      </p>
      {typeof progress === "number" && (
        <progress aria-label={`Progress for ${goal.title}`} className="h-2 w-full [&::-webkit-progress-value]:bg-primary-500 [&::-moz-progress-bar]:bg-primary-500"
          max={goal.target_value} value={Math.min(progress, goal.target_value)} />
      )}
    </div>
  );
}

export default function ResearchGoals({ owner }: { owner: string }) {
  const goals = useGoals(owner);
  const title = useId();
  const form = useId();
  const [editor, setEditor] = useState<{ id?: string } | null>(null);
  const [input, setInput] = useState(initial);
  const [formError, setFormError] = useState("");
  const [manage, setManage] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const opener = useRef<HTMLElement | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const deleted = useRef<ResearchGoal | null>(null);
  const [undoPending, setUndoPending] = useState(false);

  useEffect(() => {
    const focus = () => setRefresh((n) => n + 1);
    window.addEventListener("focus", focus);
    return () => {
      window.removeEventListener("focus", focus);
      if (undoTimer.current !== null) clearTimeout(undoTimer.current);
      deleted.current = null;
    };
  }, []);

  const finishUndo = () => {
    if (undoTimer.current !== null) clearTimeout(undoTimer.current);
    undoTimer.current = null;
    deleted.current = null;
    setUndoPending(false);
  };
  const { handleDeleteWithUndo, isDeleting } = useUndoDelete<ResearchGoal>(
    async (goal) => {
      if (deleted.current) return false;
      const removed = await goals.remove(goal.id);
      if (!removed) return false;
      deleted.current = removed;
      setUndoPending(true);
      undoTimer.current = setTimeout(finishUndo, 6500);
      if (!document.activeElement || document.activeElement === document.body) addButton.current?.focus();
      return true;
    },
    async (goal) => {
      if (deleted.current?.id !== goal.id || deleted.current.user_id !== owner) return;
      const restored = await goals.restore(deleted.current);
      if (restored) finishUndo();
    },
    { entityLabel: "Goal" },
  );

  const openEditor = (goal: ResearchGoal | null, pressed: HTMLElement) => {
    opener.current = pressed;
    goals.clearError();
    setFormError("");
    setInput(goalInput(goal));
    setEditor(goal ? { id: goal.id } : {});
  };
  const visible = manage ? goals.rows : goals.rows.filter((row) => row.status === "active").slice(0, 3);
  const setField = <K extends keyof ResearchGoalInput>(field: K, value: ResearchGoalInput[K]) =>
    setInput((current) => ({ ...current, [field]: value }));
  const fieldClass = "min-h-10 w-full rounded-control border border-border-moderate bg-bg-surface px-3 text-sm focus-visible:outline-2 focus-visible:outline-focus";

  return (
    <section aria-labelledby={title} className="space-y-3 rounded-surface border border-border-subtle bg-bg-surface p-4 sm:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={title} className="font-serif text-lg font-bold">Research Goals</h2>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" aria-expanded={manage} onClick={() => setManage(!manage)}>
            {manage ? "Show top goals" : "Manage goals"}
          </Button>
          <Button ref={addButton} type="button" onClick={(e) => openEditor(null, e.currentTarget)} disabled={goals.busy}>
            Add goal
          </Button>
        </div>
      </header>
      {!goals.loaded && goals.busy && <p role="status">Loading goals…</p>}
      {goals.error && !editor && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert">{goals.error}</p>
          <Button type="button" variant="outline" onClick={goals.reload} disabled={goals.busy}>Retry goals</Button>
        </div>
      )}
      {goals.loaded && !visible.length && <p className="text-sm text-text-secondary">{manage ? "No research goals yet." : "No active goals."}</p>}
      {visible.length > 0 && <ul className="divide-y divide-border-subtle">
        {visible.map((goal) => <li className="flex flex-wrap gap-3 py-3" key={goal.id}>
          <GoalSummary goal={goal} refresh={refresh + goals.progressRevision} />
          {manage && <div className="flex flex-wrap items-start gap-2">
            <Button type="button" variant="outline" aria-label={`Edit ${goal.title}`} onClick={(e) => openEditor(goal, e.currentTarget)} disabled={goals.busy}>Edit</Button>
            {goal.status === "active" && <Button type="button" variant="outline" aria-label={`Complete ${goal.title}`} onClick={() => void goals.setStatus(goal.id, "completed")} disabled={goals.busy}>Complete</Button>}
            {goal.status !== "archived" && <Button type="button" variant="outline" aria-label={`Archive ${goal.title}`} onClick={() => void goals.setStatus(goal.id, "archived")} disabled={goals.busy}>Archive</Button>}
            {goal.status !== "active" && <Button type="button" variant="outline" aria-label={`Reopen ${goal.title}`} onClick={() => void goals.setStatus(goal.id, "active")} disabled={goals.busy}>Reopen</Button>}
            <Button type="button" variant="outline" aria-label={`Delete ${goal.title}`} onClick={() => void handleDeleteWithUndo(goal)} disabled={goals.busy || isDeleting || undoPending}>Delete</Button>
          </div>}
        </li>)}
      </ul>}
      <FormDialog isOpen={editor !== null} onClose={() => setEditor(null)}
        title={editor?.id ? "Edit research goal" : "Add research goal"}
        description="Track a manual target or link it to research activity."
        submitText="Save goal" isLoading={goals.busy} fitVisibleViewport
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          (opener.current?.isConnected ? opener.current : addButton.current)?.focus({ preventScroll: true });
        }}
        onSubmit={async (event) => {
          event.preventDefault();
          if (!editor) return;
          setFormError("");
          const prepared = prepareResearchGoal(input);
          if (prepared.error) { setFormError(prepared.error); return; }
          if (await goals.save(input, editor.id)) setEditor(null);
        }}>
        <label htmlFor={`${form}-title`} className="block text-sm">Title</label>
        <input id={`${form}-title`} className={fieldClass} value={input.title} maxLength={120} required onChange={(e) => setField("title", e.currentTarget.value)} />
        <label className="block text-sm">Description (optional)<textarea className={fieldClass} value={input.description} onChange={(e) => setField("description", e.currentTarget.value)} /></label>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block text-sm">Target<input className={fieldClass} type="number" min={1} max={10000} step={1} required value={Number.isNaN(input.targetValue) ? "" : input.targetValue} onChange={(e) => setField("targetValue", e.currentTarget.valueAsNumber)} /></label>
          <label className="block text-sm">Target date (optional)<input className={fieldClass} type="date" min="2000-01-01" value={input.targetDate} onChange={(e) => setField("targetDate", e.currentTarget.value)} /></label>
        </div>
        <label className="block text-sm">Progress source<select className={fieldClass} value={input.source} onChange={(e) => setField("source", e.currentTarget.value as ResearchGoalSource)}>
          {Object.entries(sourceNames).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        </select></label>
        {input.source === "manual" ? <label className="block text-sm">Progress<input className={fieldClass} type="number" min={0} step={1} required value={Number.isNaN(input.progress) ? "" : input.progress} onChange={(e) => setField("progress", e.currentTarget.valueAsNumber)} /></label>
          : <p className="text-sm text-text-secondary">Linked progress starts on the goal’s creation date and counts activity since then.</p>}
        {(formError || goals.error) && <p role="alert" className="text-sm text-destructive">{formError || goals.error}</p>}
      </FormDialog>
    </section>
  );
}
