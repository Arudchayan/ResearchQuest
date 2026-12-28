import { useEffect, useRef } from "react";

import type { Paper } from "../../../types/database";
import { displayAuthors } from "../../../utils/authorName";
import { PAPER_WORK_TYPES, PAPER_WORK_TYPE_LABELS } from "../../../utils/paperWorkType";
import { Button } from "../../ui/button";
import { Field, Fields } from "../../ui/Field";
import { Input, Select, Textarea } from "../../ui/input";
import type { ManualEntry, ManualField } from "./useManualEntry";

/** Says how much room is left, once that starts to matter. */
const room = (length: number, max: number) => (length > max * 0.9 ? `${length} of ${max} characters` : undefined);

export function ManualEntryTab({ entry, onOpenExisting }: { entry: ManualEntry; onOpenExisting: (paper: Paper) => void }) {
  const { draft, set, errors, saving, match, submit } = entry;
  const formRef = useRef<HTMLFormElement>(null);
  // Focus the first invalid field so keyboard and screen reader users land on it.
  useEffect(() => {
    formRef.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
  }, [errors]);

  const field = (name: ManualField, max: number) => ({
    id: `manual-${name}`,
    value: draft[name],
    maxLength: max,
    onChange: (event: { target: { value: string } }) => set(name, event.target.value),
  });

  return (
    <form
      ref={formRef}
      // The messages beside the fields say more than the browser's own.
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <Fields saving={saving} className="space-y-4">
      <Field label="Title" error={errors.title} hint={room(draft.title.length, 255)}>
        <Input {...field("title", 255)} required placeholder="As it appears on the paper" />
      </Field>
      <Field
        label="Authors"
        hint={room(draft.authors.length, 255) ?? "Separate authors with semicolons. Write “Family, Given” when the surname comes first or has several words, and {braces} around an organization."}
      >
        <Input {...field("authors", 255)} placeholder="Doe, John; Smith, Jane" />
      </Field>
      <Field label="DOI" error={errors.doi}>
        <Input {...field("doi", 500)} placeholder="10.1038/nature12373" />
      </Field>
      <Field label="URL" error={errors.url} hint={room(draft.url.length, 500)}>
        <Input {...field("url", 500)} inputMode="url" placeholder="https://example.com/paper" />
      </Field>
      <Field label="Type">
        <Select id="manual-type" value={draft.type} onChange={(event) => set("type", event.target.value)}>
          <option value="">Not specified</option>
          {PAPER_WORK_TYPES.map((type) => <option key={type} value={type}>{PAPER_WORK_TYPE_LABELS[type]}</option>)}
        </Select>
      </Field>
      <div className="grid gap-4 sm:grid-cols-[8rem_1fr]">
        <Field label="Publication year" error={errors.year}>
          <Input {...field("year", 4)} inputMode="numeric" placeholder="2019" />
        </Field>
        <Field label="Venue">
          <Input {...field("venue", 500)} placeholder="Journal, proceedings or other venue" />
        </Field>
      </div>
      <Field label="Abstract" hint={room(draft.abstract.length, 5000)}>
        <Textarea {...field("abstract", 5000)} rows={6} placeholder="Paste or type the abstract. Paragraph breaks are kept." className="resize-y" />
      </Field>

      {errors.submit && (
        <p role="alert" className="rounded-control bg-destructive-bg p-3 text-small text-destructive">{errors.submit}</p>
      )}
      {match && (
        <div role="alert" className="rounded-control bg-bg-elevated p-3 text-small">
          <p>
            Possible duplicate: “{match.title}” by {displayAuthors(match.authors.slice(0, 3))} ({match.publication_date?.slice(0, 4)}) is
            already in your library.
          </p>
          <div className="mt-2 flex gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => onOpenExisting(match)}>Open existing paper</Button>
            <Button type="button" variant="outline" size="sm" disabled={saving} onClick={() => void submit(true)}>Add anyway</Button>
          </div>
        </div>
      )}
      <div className="flex justify-end">
        <Button type="submit" disabled={saving}>{saving ? "Adding…" : "Add paper"}</Button>
      </div>
      </Fields>
    </form>
  );
}
