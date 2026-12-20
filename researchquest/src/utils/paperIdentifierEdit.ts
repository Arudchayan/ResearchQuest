import type { Paper } from "../types/database";
import { DOI_PATTERN, sanitizeDoiInput } from "../hooks/usePapers";
import { isValidUrl } from "./security";
import {
  doisMatch,
  findLibraryPaperByDoi,
  PAPER_DOI_ALREADY_IN_LIBRARY,
} from "./paperUtils";

export interface PaperIdentifierErrors {
  doi?: string;
  url?: string;
}

export interface PaperIdentifierEdit {
  errors: PaperIdentifierErrors;
  /** Only the identifiers the user actually changed (null clears one). */
  updates: Pick<Partial<Paper>, "doi" | "source_url">;
}

/**
 * Validate DOI and source URL edits for a saved paper. A DOI that differs only
 * by spelling counts as unchanged; a DOI another saved paper already uses is
 * rejected so neither record changes.
 */
export function checkPaperIdentifierEdit(
  paper: Pick<Paper, "id" | "doi" | "source_url">,
  doiInput: string,
  urlInput: string,
  library: readonly Pick<Paper, "id" | "doi">[],
): PaperIdentifierEdit {
  const doi = doiInput.trim();
  const url = urlInput.trim();
  const errors: PaperIdentifierErrors = {};
  const updates: PaperIdentifierEdit["updates"] = {};

  const sameDoi = doi === (paper.doi ?? "") || (!!paper.doi && doisMatch(doi, paper.doi));
  if (!sameDoi) {
    if (doi) {
      const normalized = sanitizeDoiInput(doi);
      if (!DOI_PATTERN.test(normalized)) {
        errors.doi = "Invalid DOI format. Expected e.g. 10.1038/nature12373.";
      } else if (
        findLibraryPaperByDoi(
          library.filter((candidate) => candidate.id !== paper.id),
          normalized,
        )
      ) {
        errors.doi = `${PAPER_DOI_ALREADY_IN_LIBRARY}. Nothing was changed.`;
      }
    }
    updates.doi = doi || null;
  }

  if (url !== (paper.source_url ?? "")) {
    if (url && !isValidUrl(url)) {
      errors.url =
        "Invalid URL protocol. Only http:, https:, and mailto: URLs are allowed.";
    }
    updates.source_url = url || null;
  }

  return { errors, updates };
}
