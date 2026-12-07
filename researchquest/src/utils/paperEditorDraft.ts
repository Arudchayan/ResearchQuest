import type { Paper } from "../types/database";

const fields = ["title", "authors", "abstract", "status"] as const;
export type PaperEditorField = (typeof fields)[number];
type PaperEditorValues = {
  title: string;
  authors: string;
  abstract: string;
  status: Paper["status"];
};
type FieldChanges = Partial<Record<PaperEditorField, { before: string; value: string }>>;

const listAuthors = (value: string) => value.split(",").map((author) => author.trim()).filter(Boolean);
const comparable = (field: PaperEditorField, value: string) =>
  field === "authors" ? JSON.stringify(listAuthors(value)) : value;

export function paperEditorValues(paper: Paper): PaperEditorValues {
  return { title: paper.title, authors: paper.authors.join(", "), abstract: paper.abstract ?? "", status: paper.status };
}

export type PaperEditorDraft = { paperId: string; changes: FieldChanges };

export function editPaperField(draft: PaperEditorDraft, saved: PaperEditorValues, field: PaperEditorField, value: string): PaperEditorDraft {
  const before = draft.changes[field]?.before ?? saved[field];
  const changes = { ...draft.changes };
  // Store raw author input so trailing commas/spaces can still be typed.
  if (value === before) delete changes[field];
  else changes[field] = { before, value };
  return { ...draft, changes };
}

export function conflictingPaperFields(draft: PaperEditorDraft, saved: PaperEditorValues) {
  return fields.filter((field) => {
    const change = draft.changes[field];
    if (!change) return false;
    const current = comparable(field, saved[field]);
    const wanted = comparable(field, change.value);
    const before = comparable(field, change.before);
    return wanted !== before && current !== before && current !== wanted;
  });
}

export function keepPaperChanges(draft: PaperEditorDraft, saved: PaperEditorValues): PaperEditorDraft {
  const changes = { ...draft.changes };
  for (const field of conflictingPaperFields(draft, saved)) {
    const change = changes[field];
    if (change) changes[field] = { ...change, before: saved[field] };
  }
  return { ...draft, changes };
}

export function collectPaperUpdates(draft: PaperEditorDraft, saved: PaperEditorValues): Partial<Paper> {
  const updates: Partial<Paper> = {};
  for (const field of fields) {
    const change = draft.changes[field];
    if (!change) continue;
    const wanted = comparable(field, change.value);
    if (wanted === comparable(field, change.before) || wanted === comparable(field, saved[field])) continue;
    switch (field) {
      case "title": updates.title = change.value; break;
      case "authors": updates.authors = listAuthors(change.value); break;
      case "abstract": updates.abstract = change.value || null; break;
      case "status": updates.status = change.value as Paper["status"]; break;
    }
  }
  return updates;
}
