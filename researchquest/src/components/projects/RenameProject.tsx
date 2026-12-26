import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from "react";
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
  const returnFocus = useRef(false);
  const stopTracking = useRef<(() => void) | null>(null);
  const pending = useRef(false);
  const current = useRef(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    current.current = true;
    return () => {
      current.current = false;
      stopTracking.current?.();
    };
  }, []);
  useLayoutEffect(() => {
    if (editing) {
      input.current?.focus();
    } else if (returnFocus.current) {
      returnFocus.current = false;
      // The removed form normally leaves focus on body. Never override a
      // control that took focus before the closing render committed.
      if (document.activeElement === document.body) trigger.current?.focus();
    }
  }, [editing]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (pending.current || !draft.trim() || draft.trim() === name) return;
    const form = event.currentTarget;
    let leftForm = !form.contains(document.activeElement) && document.activeElement !== document.body;
    const trackOutside = (event: Event) => {
      if (event.target instanceof Node && !form.contains(event.target)) leftForm = true;
    };
    document.addEventListener("focusin", trackOutside);
    document.addEventListener("pointerdown", trackOutside, true);
    const cleanup = () => {
      document.removeEventListener("focusin", trackOutside);
      document.removeEventListener("pointerdown", trackOutside, true);
      stopTracking.current = null;
    };
    stopTracking.current = cleanup;
    pending.current = true;
    setSaving(true);
    setProblem("");
    try {
      await onSave(draft);
      // A user who moved away may deliberately return before settlement.
      if (current.current) close(form.contains(document.activeElement) || !leftForm);
    } catch (error) {
      if (current.current) {
        setProblem(error instanceof Error ? error.message : "Could not save the name. Try again.");
      }
    } finally {
      cleanup();
      pending.current = false;
      if (current.current) setSaving(false);
    }
  }

  function close(restoreFocus = true) {
    returnFocus.current = restoreFocus;
    setEditing(false);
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
      <Button type="button" size="sm" variant="outline" disabled={saving} onClick={() => close()}>Cancel</Button>
    </div>
  </form>;
}
