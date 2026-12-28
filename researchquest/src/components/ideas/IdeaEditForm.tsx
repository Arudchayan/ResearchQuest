import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import type { useIdeas } from "../../hooks/useIdeas";
import { askBeforeLeaving, useUnsavedForm } from "../../lib/unsavedText";
import { isHeldBack } from "../../lib/rowSaves";
import type { Idea } from "../../types/database";
import { Button } from "../ui/button";
import { Field, Fields } from "../ui/Field";
import { Textarea } from "../ui/input";
import { dropIdeaEdit, editOf, ideaColumns, ideaUpdates, keepIdeaEdit, keptIdeaEdit, type IdeaTextField } from "./ideaEdit";

/**
 * Edits a copy of the idea's own words, taken when the form opens. Only what
 * someone changed is sent, so a change made elsewhere meanwhile is never put back.
 */
export function IdeaEditForm({ idea, startAt, onUpdate, onDone }: {
  idea: Idea;
  /** The field to begin in. */
  startAt: IdeaTextField;
  onUpdate: ReturnType<typeof useIdeas>["updateIdea"];
  onDone: () => void;
}) {
  const [kept] = useState(() => keptIdeaEdit(idea.user_id, idea.id));
  const [base] = useState(() => kept?.base ?? editOf(idea));
  const [edit, setEdit] = useState(kept?.edit ?? base);
  const [errors, setErrors] = useState<ReturnType<typeof ideaUpdates>["errors"]>({});
  const [saving, setSaving] = useState(false);
  // From here on the form holds it.
  useEffect(() => dropIdeaEdit(idea.user_id, idea.id), [idea.user_id, idea.id]);

  // A late answer must not close a form that was cancelled and opened again.
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => { open.current = false; };
  }, []);

  const bind = (field: IdeaTextField) => ({
    value: edit[field],
    autoFocus: startAt === field,
    onChange: (event: { target: { value: string } }) => {
      const next = { ...edit, [field]: event.target.value };
      setEdit(next);
      // Too long is said while typing; an empty title only on saving.
      setErrors((current) => ({ ...current, [field]: event.target.value.trim() ? ideaUpdates({ edit: next, base }).errors[field] : undefined }));
    },
  });

  /** False while the edit is still only in the form. */
  const save = async () => {
    const result = ideaUpdates({ edit, base });
    setErrors(result.errors);
    if (Object.values(result.errors).some(Boolean)) return false;
    if (Object.keys(result.updates).length > 0) {
      setSaving(true);
      const ok = await onUpdate(idea.id, result.updates, idea.stage, ideaColumns(base));
      // An edit that clashed or has to wait is kept, and the notice above the page says so.
      const held = isHeldBack("ideas", idea.id);
      if (open.current) setSaving(false);
      if (!ok && !held) return false;
      if (!held) toast.success("Idea saved");
    }
    if (open.current) onDone();
    return true;
  };
  const dirty = Object.keys(ideaUpdates({ edit, base }).updates).length > 0;
  useUnsavedForm(dirty ? { label: `idea “${idea.title}”`, save, putAway: () => keepIdeaEdit(idea.user_id, idea.id, { edit, base }) } : null);

  return (
    <form aria-label="Edit idea" onSubmit={(event) => { event.preventDefault(); void save(); }} className="mt-4">
      <Fields saving={saving} className="flex flex-col gap-4">
      <Field label="Idea" hint="A statement that evidence can support or challenge." error={errors.title}>
        <Textarea {...bind("title")} rows={2} required onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }} />
      </Field>
      <Field label="Description" hint="Markdown." error={errors.description}>
        <Textarea {...bind("description")} rows={8} />
      </Field>
      <Field label="Success criterion" hint="What result would support this idea?" error={errors.success}>
        <Textarea {...bind("success")} rows={3} />
      </Field>
      <Field label="Falsification criterion" hint="What result would show that it is wrong?" error={errors.falsification}>
        <Textarea {...bind("falsification")} rows={3} />
      </Field>
      <div className="sticky -bottom-8 -mb-8 flex justify-end gap-2 border-t border-border-subtle bg-bg-surface py-3">
        <Button type="button" variant="outline" onClick={() => askBeforeLeaving(onDone)}>Cancel</Button>
        <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save changes"}</Button>
      </div>
      </Fields>
    </form>
  );
}
