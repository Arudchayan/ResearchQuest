import { useState } from "react";

import { DOI_PATTERN, normalizeDoi } from "../../../hooks/usePapers";
import { useUnsavedForm } from "../../../lib/unsavedText";
import { useAppStore } from "../../../store/appStore";
import type { Paper, PaperDraft } from "../../../types/database";
import { findLikelyDuplicate, parseManualAuthors } from "../../../utils/paperUtils";
import { isValidUrl } from "../../../utils/security";

const MAX_AUTHORS = 50;
const EMPTY = { title: "", authors: "", doi: "", url: "", type: "", year: "", venue: "", abstract: "" };

export type ManualField = keyof typeof EMPTY;
type Errors = { [field in ManualField | "submit"]?: string | undefined };

/** The first thing wrong with what was typed, or nothing. */
function check(draft: typeof EMPTY, authors: string[]): Errors | null {
  const year = Number(draft.year);
  if (!draft.title) return { title: "Title is required" };
  if (authors.length > MAX_AUTHORS) return { submit: `Too many authors (max ${MAX_AUTHORS}).` };
  if (draft.doi && !DOI_PATTERN.test(normalizeDoi(draft.doi))) return { doi: "Invalid DOI format. Expected e.g. 10.1038/nature12373." };
  if (draft.url && !isValidUrl(draft.url)) return { url: "Invalid URL protocol. Only http:, https:, and mailto: URLs are allowed." };
  if (draft.year && (!/^\d{4}$/.test(draft.year) || year < 1000 || year > new Date().getFullYear() + 1))
    return { year: "Enter a four-digit publication year, e.g. 2019." };
  return null;
}

/** A paper typed in by hand. Held above the tab, so it survives a look at another one. */
export function useManualEntry({ initial, onAdd, onAdded }: {
  initial: Partial<typeof EMPTY>;
  onAdd: (draft: PaperDraft) => Promise<Paper | null>;
  onAdded: (paper: Paper) => void;
}) {
  const [draft, setDraft] = useState({ ...EMPTY, ...initial });
  const [typed, setTyped] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  // A likely duplicate of the form as submitted; editing a field drops it.
  const [match, setMatch] = useState<Paper | null>(null);

  const set = (field: ManualField, value: string) => {
    setDraft((current) => ({ ...current, [field]: value }));
    setTyped(true);
    setMatch(null);
    // Unchanged errors stay the same object: a new one moves focus to its field.
    setErrors((current) => (current[field] || current.submit ? { ...current, [field]: undefined, submit: undefined } : current));
  };

  /** False while the paper is still only in the form. */
  const submit = async (confirmed = false): Promise<boolean> => {
    const entry = Object.fromEntries(Object.entries(draft).map(([field, value]) => [field, value.trim()])) as typeof EMPTY;
    const authors = parseManualAuthors(entry.authors);
    const problem = check(entry, authors);
    setErrors(problem ?? {});
    if (problem) return false;

    const paper: PaperDraft = {
      title: entry.title,
      authors,
      captured_from: "manual",
      ...(entry.doi && { doi: normalizeDoi(entry.doi) }),
      ...(entry.url && { source_url: entry.url }),
      ...(entry.year && { publication_date: entry.year }),
      ...(entry.venue && { venue: entry.venue }),
      ...(entry.type && { work_type: entry.type }),
      ...(entry.abstract && { abstract: entry.abstract }),
    };
    const duplicate = confirmed ? null : findLikelyDuplicate(paper, useAppStore.getState().papers);
    setMatch(duplicate ?? null);
    if (duplicate) return false;

    setSaving(true);
    try {
      const created = await onAdd(paper);
      if (!created) return false;
      setDraft(EMPTY);
      setTyped(false);
      release();
      onAdded(created);
      return true;
    } catch {
      setErrors({ submit: "Failed to add paper." });
      return false;
    } finally {
      setSaving(false);
    }
  };

  const title = draft.title.trim();
  const release = useUnsavedForm(typed && Object.values(draft).some((value) => value.trim())
    ? { label: title ? `new paper “${title}”` : "new paper", save: () => submit() }
    : null);

  return { draft, set, errors, clearErrors: () => setErrors({}), saving, match, submit };
}

export type ManualEntry = ReturnType<typeof useManualEntry>;
