import { paperDraftProblem, type PaperRowResult } from "../hooks/usePapers";
import type { Paper, PaperDraft } from "../types/database";
import type { BibTeXEntry } from "./bibtexParser";
import {
  buildPaperPayloadFromBibTeX,
  findLibraryPaperByDoi,
  findLikelyDuplicate,
  normalizeDoi,
} from "./paperUtils";

export type ImportStatus = "new" | "possible" | "existing" | "repeat" | "incomplete";

export interface ImportRow {
  entry: BibTeXEntry;
  draft: PaperDraft;
  status: ImportStatus;
  /** Why the row is incomplete. */
  problem?: string;
  /** The saved or earlier work this row matches. */
  match?: PaperDraft & { id?: string };
}

/** Classify every entry of a reference file against the library before saving. */
export function classifyImportRows(
  entries: readonly BibTeXEntry[],
  library: readonly Paper[],
): ImportRow[] {
  const earlier: PaperDraft[] = [];
  return entries.map((entry) => {
    const draft = entry.draft ?? buildPaperPayloadFromBibTeX(entry);
    const problem =
      entry.problem ?? (entry.title?.trim() ? paperDraftProblem(draft) : "Missing title");
    if (problem) return { entry, draft, status: "incomplete", problem };

    const saved = findLibraryPaperByDoi(library, draft.doi);
    if (saved) return { entry, draft, status: "existing", match: saved };
    const repeated = draft.doi
      ? earlier.find((row) => row.doi && normalizeDoi(row.doi) === normalizeDoi(draft.doi!))
      : undefined;
    if (repeated) return { entry, draft, status: "repeat", match: repeated };

    const match = findLikelyDuplicate(draft, library) ?? findLikelyDuplicate(draft, earlier);
    earlier.push(draft);
    return { entry, draft, status: match ? "possible" : "new", match };
  });
}

const SKIPPED = {
  new: "not-selected",
  possible: "possible-duplicate",
  existing: "already-in-library",
  repeat: "repeated-in-file",
  incomplete: "incomplete",
} as const;

/**
 * One line per entry of the file, built from the file and the ids it resolved
 * to; nothing else from the workspace goes in.
 */
export function buildImportReceipt(
  rows: readonly ImportRow[],
  results: ReadonlyMap<string, PaperRowResult>,
) {
  return rows.map(({ entry, status, problem, match }) => {
    const result = results.get(entry.id);
    const disposition = !result
      ? SKIPPED[status]
      : result.outcome === "existing"
        ? SKIPPED.existing
        : result.outcome === "invalid"
          ? SKIPPED.incomplete
          : result.outcome;
    const paperId = result?.paperId ?? (status === "existing" ? match?.id : undefined);
    return {
      sourceKey: (entry.originalId ?? entry.id).slice(0, 200),
      title: entry.title?.trim().slice(0, 300) ?? "",
      disposition,
      ...(paperId && { paperId }),
      ...(!result && status === "possible" && match?.id && { possibleMatchId: match.id }),
      ...(problem && { detail: problem }),
    };
  });
}
