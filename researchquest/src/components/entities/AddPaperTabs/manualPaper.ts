import { DOI_PATTERN, normalizeDoi } from "../../../hooks/usePapers";
import type { PaperDraft } from "../../../types/database";
import { parseManualAuthors } from "../../../utils/paperUtils";
import { isValidUrl } from "../../../utils/security";

const MAX_AUTHORS = 50;

/** The form for a paper typed in by hand, as it starts. */
export const EMPTY_PAPER = { title: "", authors: "", doi: "", url: "", type: "", year: "", venue: "", abstract: "" };

export type ManualDraft = typeof EMPTY_PAPER;
export type ManualField = keyof ManualDraft;
export type ManualErrors = { [field in ManualField | "submit"]?: string | undefined };

/** The first thing wrong with what was typed, or nothing. */
function check(draft: ManualDraft, authors: string[]): ManualErrors | null {
  const year = Number(draft.year);
  if (!draft.title) return { title: "Title is required" };
  if (authors.length > MAX_AUTHORS) return { submit: `Too many authors (max ${MAX_AUTHORS}).` };
  if (draft.doi && !DOI_PATTERN.test(normalizeDoi(draft.doi))) return { doi: "Invalid DOI format. Expected e.g. 10.1038/nature12373." };
  if (draft.url && !isValidUrl(draft.url)) return { url: "Invalid URL protocol. Only http:, https:, and mailto: URLs are allowed." };
  if (draft.year && (!/^\d{4}$/.test(draft.year) || year < 1000 || year > new Date().getFullYear() + 1))
    return { year: "Enter a four-digit publication year, e.g. 2019." };
  return null;
}

/** The paper the form describes, or what has to be put right first. */
export function manualPaper(draft: ManualDraft): { paper: PaperDraft; problem: null } | { paper: null; problem: ManualErrors } {
  const entry = Object.fromEntries(Object.entries(draft).map(([field, value]) => [field, value.trim()])) as ManualDraft;
  const authors = parseManualAuthors(entry.authors);
  const problem = check(entry, authors);
  if (problem) return { paper: null, problem };
  return {
    problem: null,
    paper: {
      title: entry.title,
      authors,
      captured_from: "manual",
      ...(entry.doi && { doi: normalizeDoi(entry.doi) }),
      ...(entry.url && { source_url: entry.url }),
      ...(entry.year && { publication_date: entry.year }),
      ...(entry.venue && { venue: entry.venue }),
      ...(entry.type && { work_type: entry.type }),
      ...(entry.abstract && { abstract: entry.abstract }),
    },
  };
}
