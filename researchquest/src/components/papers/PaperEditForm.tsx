import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import type { usePapers } from "../../hooks/usePapers";
import { isHeldBack } from "../../lib/rowSaves";
import { askBeforeLeaving, useUnsavedForm } from "../../lib/unsavedText";
import type { Paper } from "../../types/database";
import { Button } from "../ui/button";
import { Field, Fields } from "../ui/Field";
import { Input, Textarea } from "../ui/input";
import { draftOf, dropPaperEdit, keepPaperEdit, keptPaperEdit, paperUpdates, type PaperDraft } from "./paperEdit";

/**
 * Edits a copy of the paper taken when the form opens. Only the fields someone
 * changed are sent, so a change made elsewhere meanwhile is never put back.
 */
export function PaperEditForm({ paper, onUpdate, onDone }: {
  paper: Paper;
  onUpdate: ReturnType<typeof usePapers>["updatePaper"];
  onDone: () => void;
}) {
  const [kept] = useState(() => keptPaperEdit(paper.user_id, paper.id));
  const [opened] = useState(kept?.opened ?? paper);
  const [saved] = useState(() => draftOf(opened));
  const [draft, setDraft] = useState(kept?.draft ?? saved);
  const [errors, setErrors] = useState<ReturnType<typeof paperUpdates>["errors"]>({});
  const [saving, setSaving] = useState(false);
  // From here on the form holds it.
  useEffect(() => dropPaperEdit(paper.user_id, paper.id), [paper.user_id, paper.id]);

  const dirty = (Object.keys(saved) as (keyof PaperDraft)[]).some((field) => draft[field] !== saved[field]);

  // A late answer must not close a form that was cancelled and opened again.
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => { open.current = false; };
  }, []);

  const bind = (field: keyof PaperDraft) => ({
    value: draft[field],
    onChange: (event: { target: { value: string } }) => {
      setDraft((current) => ({ ...current, [field]: event.target.value }));
      setErrors((current) => ({ ...current, [field]: undefined }));
    },
  });

  /** False while the edit is still only in the form. */
  const save = async () => {
    const result = paperUpdates({ opened, draft });
    setErrors(result.errors);
    if (Object.values(result.errors).some(Boolean)) return false;
    if (Object.keys(result.updates).length > 0) {
      setSaving(true);
      const ok = await onUpdate(paper.id, result.updates, {}, opened);
      // An edit that clashed or has to wait is kept, and the notice above the page says so.
      const held = isHeldBack("papers", paper.id);
      if (open.current) setSaving(false);
      if (!ok && !held) return false;
      if (!held) toast.success("Paper saved");
    }
    if (open.current) onDone();
    return true;
  };
  useUnsavedForm(dirty ? { label: `paper “${paper.title}”`, save, putAway: () => keepPaperEdit({ opened, draft }) } : null);

  return (
    <form aria-label="Edit paper" onSubmit={(event) => { event.preventDefault(); void save(); }} className="mt-4">
      <Fields saving={saving} className="flex flex-col gap-4">
      <Field label="Title" error={errors.title}>
        <Textarea {...bind("title")} rows={2} maxLength={255} required autoFocus onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }} />
      </Field>
      <Field label="Authors" hint="Separate names with semicolons.">
        <Input {...bind("authors")} maxLength={1000} placeholder="García, Ana; Doe, John" />
      </Field>
      <Field label="DOI" error={errors.doi}>
        <Input {...bind("doi")} maxLength={500} placeholder="10.1038/nature12373" />
      </Field>
      <Field label="Source URL" error={errors.url}>
        <Input {...bind("url")} inputMode="url" maxLength={500} placeholder="https://example.com/paper" />
      </Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Volume"><Input {...bind("volume")} maxLength={50} /></Field>
        <Field label="Issue"><Input {...bind("issue")} maxLength={50} /></Field>
        <Field label="Pages"><Input {...bind("pages")} maxLength={50} /></Field>
      </div>
      <Field label="Other links" hint="One per line: a name, then the address." error={errors.links}>
        <Textarea {...bind("links")} rows={2} placeholder="Publisher page https://…" />
      </Field>
      <Field label="Abstract">
        <Textarea {...bind("abstract")} rows={10} maxLength={10000} className="font-serif text-reading" />
      </Field>
      <div className="sticky -bottom-8 -mb-8 flex justify-end gap-2 border-t border-border-subtle bg-bg-surface py-3">
        <Button type="button" variant="outline" onClick={() => askBeforeLeaving(onDone)}>Cancel</Button>
        <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save changes"}</Button>
      </div>
      </Fields>
    </form>
  );
}
