import type { Paper } from "../types/database";

/** How papers without a publication year are treated by the year filter. */
export type UndatedMode = "hide" | "include" | "only";

export interface PaperYearFilter {
  from: string;
  to: string;
  undated: UndatedMode;
}

export const EMPTY_YEAR_FILTER: PaperYearFilter = { from: "", to: "", undated: "hide" };

/** Four-digit publication year of a paper, or null when it has none. */
export function paperPublicationYear(paper: Pick<Paper, "publication_date">): number | null {
  const match = paper.publication_date?.match(/\d{4}/);
  return match ? Number(match[0]) : null;
}

function parseBound(value: string): number | null {
  return /^\d{4}$/.test(value.trim()) ? Number(value.trim()) : null;
}

/** A bound that is typed but not a four-digit year, or a start after the end. */
export function yearFilterError(filter: PaperYearFilter): string | null {
  const from = filter.from.trim();
  const to = filter.to.trim();
  if ((from && parseBound(from) === null) || (to && parseBound(to) === null)) {
    return "Use four-digit years, e.g. 2018.";
  }
  const start = parseBound(from);
  const end = parseBound(to);
  if (start !== null && end !== null && start > end) {
    return "The start year is after the end year.";
  }
  return null;
}

/** True when the filter narrows the list at all. */
export function isYearFilterActive(filter: PaperYearFilter): boolean {
  return Boolean(filter.from.trim() || filter.to.trim() || filter.undated === "only");
}

/**
 * Inclusive year range. Undated papers are hidden while a range is set unless
 * the researcher includes them, and "only" is a separate path to just them.
 */
export function matchesYearFilter(
  paper: Pick<Paper, "publication_date">,
  filter: PaperYearFilter,
): boolean {
  if (!isYearFilterActive(filter)) return true;
  if (yearFilterError(filter)) return false;
  const year = paperPublicationYear(paper);
  if (filter.undated === "only") return year === null;
  if (year === null) return filter.undated === "include";
  const start = parseBound(filter.from);
  const end = parseBound(filter.to);
  return (start === null || year >= start) && (end === null || year <= end);
}
