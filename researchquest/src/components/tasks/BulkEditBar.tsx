import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { useAppStore } from "../../store/appStore";
import { dateInputValue } from "../../utils/time";
import type { Task } from "../../types/database";
import { SELECT } from "./TaskToolbar";
import { CATEGORIES, PRIORITIES } from "./taskTypes";

type Field = "priority" | "category" | "due_date";
const FIELD_LABEL: Record<Field, string> = { priority: "priority", category: "category", due_date: "due date" };
const PREVIEW_LIMIT = 10;

const valueOf = (task: Task, field: Field) =>
  field === "due_date" ? dateInputValue(task.due_date) : task[field] ?? "";
const patch = (field: Field, value: string | null | undefined) => ({ [field]: value || null }) as Partial<Task>;
const tasksWord = (count: number) => `${count} ${count === 1 ? "task" : "tasks"}`;
const titles = (tasks: readonly Task[]) => {
  const names = tasks.slice(0, PREVIEW_LIMIT).map((task) => `“${task.title}”`).join(", ");
  return tasks.length > PREVIEW_LIMIT ? `${names} and ${tasks.length - PREVIEW_LIMIT} more` : names;
};

interface Props {
  /** The cards on screen. */
  listed: readonly Task[];
  /** Always a subset of `listed`. */
  selected: readonly Task[];
  selecting: boolean;
  /** Null leaves selection mode. */
  onSelect: (ids: ReadonlySet<string> | null) => void;
  updateTask: (id: string, updates: Partial<Task>) => Promise<boolean>;
}

/** Changes one shared field on the explicitly selected tasks, after a preview. */
export function BulkEditBar({ listed, selected, selecting, onSelect, updateTask }: Props) {
  const [field, setField] = useState<Field>("priority");
  const [value, setValue] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [report, setReport] = useState("");
  const savingRef = useRef(false);
  const [saving, setSaving] = useState(false);

  // Leaving selection mode unmounts its controls; focus returns to the button that opened it.
  const openerRef = useRef<HTMLButtonElement>(null);
  const wasSelecting = useRef(false);
  useEffect(() => {
    if (wasSelecting.current && !selecting) openerRef.current?.focus();
    wasSelecting.current = selecting;
  }, [selecting]);

  if (!selecting) {
    if (listed.length === 0) return null;
    return (
      <div className="mb-3 flex justify-end">
        <Button ref={openerRef} type="button" size="sm" variant="outline" onClick={() => { setReport(""); onSelect(new Set()); }}>
          Select tasks
        </Button>
      </div>
    );
  }

  // A priority is never empty; a category or a date can be cleared.
  const ready = field !== "priority" || value !== "";
  const changing = selected.filter((task) => valueOf(task, field) !== value);
  const target = value || (field === "category" ? "Inbox" : "none");

  const revert = async (changed: readonly Task[], applied: string) => {
    const failed: Task[] = [];
    for (const before of changed) {
      const current = useAppStore.getState().tasks.find((task) => task.id === before.id);
      // A later edit, or a delete, is left as it is.
      if (!current || valueOf(current, field) !== applied) continue;
      if (!await updateTask(before.id, patch(field, before[field]))) failed.push(before);
    }
    if (failed.length) toast.error(`Undo did not save ${titles(failed)}`);
  };

  const apply = async () => {
    setConfirming(false);
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setReport("");
    const done: Task[] = [];
    const failed: Task[] = [];
    for (const task of changing) {
      const saved = await updateTask(task.id, patch(field, value)).catch(() => false);
      (saved ? done : failed).push(task);
    }
    savingRef.current = false;
    setSaving(false);
    // What failed stays selected, ready to retry.
    onSelect(new Set(failed.map((task) => task.id)));
    setReport(failed.length
      ? `${tasksWord(done.length)} updated. Not saved: ${titles(failed)}.`
      : `${tasksWord(done.length)} updated.`);
    if (done.length) {
      toast.success(`Changed ${FIELD_LABEL[field]} on ${tasksWord(done.length)}`, {
        duration: 6000,
        action: { label: "Undo", onClick: () => void revert(done, value) },
      });
    }
  };

  return (
    <div role="group" aria-label="Bulk edit" className="sticky top-0 z-10 mb-3 space-y-2 rounded-surface border border-border-moderate bg-bg-surface p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span role="status" className="text-small text-text-primary">{selected.length} selected</span>
        <Button type="button" size="sm" variant="ghost" onClick={() => onSelect(new Set(listed.map((task) => task.id)))}>
          Select all {listed.length} shown
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={saving || selected.length === 0} onClick={() => { setReport(""); onSelect(new Set()); }}>
          Clear selection
        </Button>
        <select
          aria-label="Field to change"
          value={field}
          onChange={(event) => { setField(event.target.value as Field); setValue(""); }}
          className={SELECT}
        >
          <option value="priority">Priority</option>
          <option value="category">Category</option>
          <option value="due_date">Due date</option>
        </select>
        {field === "due_date" ? (
          <input type="date" aria-label="New due date (blank clears it)" value={value} onChange={(event) => setValue(event.target.value)} className={SELECT} />
        ) : (
          <select aria-label={`New ${field}`} value={value} onChange={(event) => setValue(event.target.value)} className={`${SELECT} capitalize`}>
            <option value="" disabled={field === "priority"}>{field === "priority" ? "Choose…" : "Inbox"}</option>
            {(field === "priority" ? PRIORITIES : CATEGORIES).map((option) => <option key={option} value={option}>{option}</option>)}
          </select>
        )}
        <Button type="button" size="sm" disabled={!ready || changing.length === 0 || saving} onClick={() => setConfirming(true)}>
          Review change
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={saving} onClick={() => onSelect(null)}>Done selecting</Button>
      </div>
      {report && <p role="alert" className="wrap-break-word text-small text-text-secondary">{report}</p>}
      <ConfirmDialog
        isOpen={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={() => void apply()}
        title={`Change ${FIELD_LABEL[field]} on ${tasksWord(changing.length)}?`}
        message={`New ${FIELD_LABEL[field]}: ${target}. Changes ${titles(changing)}.${selected.length > changing.length ? ` ${selected.length - changing.length} selected already match.` : ""}`}
        confirmText="Apply change"
        variant="warning"
      />
    </div>
  );
}
