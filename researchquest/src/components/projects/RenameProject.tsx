import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { renameResearchProject, type ResearchProject } from "../../lib/researchProjects";
import { Button } from "../ui/button";

export default function RenameProject({ owner, project, onSaved }: {
  owner: string;
  project: ResearchProject;
  onSaved: () => void;
}) {
  const fieldId = useId();
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const pending = useRef(false);
  const current = useRef(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(project.name);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    current.current = true;
    return () => { current.current = false; };
  }, []);
  useEffect(() => {
    if (editing) input.current?.focus();
  }, [editing]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (pending.current || !draft.trim() || draft.trim() === project.name) return;
    pending.current = true;
    setSaving(true);
    setProblem("");
    try {
      await renameResearchProject(owner, project, draft);
      if (current.current) onSaved();
    } catch (error) {
      if (current.current) {
        setProblem(error instanceof Error ? error.message : "Could not save the project name. Try again.");
      }
    } finally {
      pending.current = false;
      if (current.current) setSaving(false);
    }
  }

  if (!editing) return <Button type="button" ref={trigger} size="sm" variant="outline" onClick={() => {
    setDraft(project.name);
    setProblem("");
    setEditing(true);
  }}>Rename project</Button>;

  return <form className="space-y-2" onSubmit={(event) => { void save(event); }}>
    <label className="block font-medium" htmlFor={fieldId}>Project name</label>
    <input id={fieldId} ref={input} className="w-full rounded-control border border-border-moderate bg-bg-surface px-2 py-1"
      required maxLength={160} readOnly={saving} value={draft} onChange={(event) => setDraft(event.target.value)} />
    {problem && <p role="alert">{problem}</p>}
    <div className="flex gap-2">
      <Button type="submit" size="sm" disabled={saving || !draft.trim() || draft.trim() === project.name}>
        {saving ? "Saving…" : "Save name"}
      </Button>
      <Button type="button" size="sm" variant="outline" disabled={saving} onClick={() => {
        setEditing(false);
        requestAnimationFrame(() => trigger.current?.focus());
      }}>Cancel</Button>
    </div>
  </form>;
}
