import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import type { usePapers } from "../../hooks/usePapers";
import { isHeldBack } from "../../lib/rowSaves";
import { useUnsavedForm } from "../../lib/unsavedText";
import { useAppStore } from "../../store/appStore";
import type { Paper } from "../../types/database";
import { accessLinksText, cleanLocator, parseAccessLinks } from "../../utils/paperFields";
import { checkPaperIdentifierEdit } from "../../utils/paperIdentifierEdit";
import { parseManualAuthors } from "../../utils/paperUtils";
import { Button } from "../ui/button";
import { Field } from "../ui/Field";
import { Input, Textarea } from "../ui/input";

const draftOf = (paper: Paper) => ({
  title: paper.title,
  authors: paper.authors.join("; "),
  doi: paper.doi ?? "",
  url: paper.source_url ?? "",
  volume: paper.volume ?? "",
  issue: paper.issue ?? "",
  pages: paper.pages ?? "",
  links: accessLinksText(paper.access_links),
  abstract: paper.abstract ?? "",
});
type Draft = ReturnType<typeof draftOf>;

/** The fields that were edited, checked, as an update; or what is wrong with them. */
function toUpdates(paper: Paper, saved: Draft, draft: Draft) {
  const changed = (field: keyof Draft) => draft[field] !== saved[field];
  const identifiers = checkPaperIdentifierEdit(
    { id: paper.id, doi: saved.doi, source_url: saved.url },
    draft.doi,
    draft.url,
    useAppStore.getState().papers,
  );
  const links = parseAccessLinks(draft.links);
  const errors: Partial<Record<"doi" | "url" | "links", string | undefined>> = { ...identifiers.errors, links: links.error };
  const updates: Partial<Paper> = {
    ...(changed("title") && { title: draft.title }),
    ...(changed("authors") && { authors: parseManualAuthors(draft.authors) }),
    ...(changed("abstract") && { abstract: draft.abstract || null }),
    ...(changed("volume") && { volume: cleanLocator(draft.volume) ?? null }),
    ...(changed("issue") && { issue: cleanLocator(draft.issue) ?? null }),
    ...(changed("pages") && { pages: cleanLocator(draft.pages) ?? null }),
    ...(changed("links") && { access_links: links.links }),
    ...identifiers.updates,
  };
  return { updates, errors };
}

/**
 * Edits a copy of the paper taken when the form opens. Only the fields someone
 * changed are sent, so a change made elsewhere meanwhile is never put back.
 */
export function PaperEditForm({ paper, onUpdate, onDirtyChange, onDone }: {
  paper: Paper;
  onUpdate: ReturnType<typeof usePapers>["updatePaper"];
  onDirtyChange: (dirty: boolean) => void;
  onDone: () => void;
}) {
  // The row as it was opened, so a save can tell what changed elsewhere since.
  const [opened] = useState(paper);
  const [saved] = useState(() => draftOf(opened));
  const [draft, setDraft] = useState(saved);
  const [errors, setErrors] = useState<ReturnType<typeof toUpdates>["errors"]>({});
  const [saving, setSaving] = useState(false);

  const dirty = (Object.keys(saved) as (keyof Draft)[]).some((field) => draft[field] !== saved[field]);
  useEffect(() => {
    onDirtyChange(dirty);
    return () => onDirtyChange(false);
  }, [dirty, onDirtyChange]);

  // A late answer must not close a form that was cancelled and opened again.
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => { open.current = false; };
  }, []);

  const bind = (field: keyof Draft) => ({
    value: draft[field],
    onChange: (event: { target: { value: string } }) => {
      setDraft((current) => ({ ...current, [field]: event.target.value }));
      setErrors((current) => ({ ...current, [field]: undefined }));
    },
  });

  const save = async () => {
    const result = toUpdates(paper, saved, draft);
    setErrors(result.errors);
    if (Object.values(result.errors).some(Boolean)) return;
    if (Object.keys(result.updates).length === 0) return onDone();
    setSaving(true);
    const ok = await onUpdate(paper.id, result.updates, {}, opened);
    if (!open.current) return;
    setSaving(false);
    // An edit that clashed or has to wait is kept, and the notice above the page says so.
    const held = isHeldBack("papers", paper.id);
    if (!ok && !held) return;
    if (!held) toast.success("Paper saved");
    onDone();
  };
  useUnsavedForm(dirty ? { label: `paper “${paper.title}”`, save } : null);

  return (
    <form aria-label="Edit paper" onSubmit={(event) => { event.preventDefault(); void save(); }} className="mt-4 flex flex-col gap-4">
      <Field label="Title">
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
        <Button type="button" variant="outline" onClick={onDone}>Cancel</Button>
        <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save changes"}</Button>
      </div>
    </form>
  );
}
