import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useUnsavedForm } from "../../lib/unsavedText";
import { Button } from "../ui/button";

export default function RenameProject({ name, label, kind, maxLength, onSave }: {
  name: string;
  label: string;
  kind: "project" | "milestone";
  maxLength: number;
  onSave: (draft: string) => Promise<void>;
}) {
  const fieldId = useId();
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const pending = useRef(false);
  const current = useRef(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    current.current = true;
    return () => { current.current = false; };
  }, []);
  useEffect(() => {
    if (editing) input.current?.focus();
  }, [editing]);

  async function save(event?: FormEvent) {
    event?.preventDefault();
    if (pending.current || !draft.trim() || draft.trim() === name) return;
    pending.current = true;
    setSaving(true);
    setProblem("");
    try {
      await onSave(draft);
      if (current.current) close();
    } catch (error) {
      if (current.current) {
        setProblem(error instanceof Error ? error.message : "Could not save the name. Try again.");
      }
    } finally {
      pending.current = false;
      if (current.current) setSaving(false);
    }
  }

  useUnsavedForm(editing && draft.trim() !== name ? { label: `${kind} name “${draft.trim()}”`, save } : null);

  function close() {
    setEditing(false);
    requestAnimationFrame(() => trigger.current?.focus());
  }

  if (!editing) return <Button type="button" ref={trigger} size="sm" variant="outline" aria-label={kind === "milestone" ? `Rename milestone ${name}` : undefined} onClick={() => {
    setDraft(name);
    setProblem("");
    setEditing(true);
  }}>Rename {kind}</Button>;

  return <form className="space-y-2" onSubmit={(event) => { void save(event); }}>
    <label className="block font-medium" htmlFor={fieldId}>{label}</label>
    <input id={fieldId} ref={input} className="w-full rounded-control border border-border-moderate bg-bg-surface px-2 py-1"
      required maxLength={maxLength} readOnly={saving} value={draft} onChange={(event) => setDraft(event.target.value)} />
    {problem && <p role="alert">{problem}</p>}
    <div className="flex gap-2">
      <Button type="submit" size="sm" disabled={saving || !draft.trim() || draft.trim() === name}>
        {saving ? "Saving…" : "Save name"}
      </Button>
      <Button type="button" size="sm" variant="outline" disabled={saving} onClick={close}>Cancel</Button>
    </div>
  </form>;
}
