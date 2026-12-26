/**
 * One reading of a saved paper for everything that writes a reference: the
 * citation styles, BibTeX and RIS.
 */
import type { Paper } from "../types/database";
import { MORE_AUTHORS, parseAuthorName, type AuthorName } from "./authorName";
import { normalizePaperWorkType, type PaperWorkType } from "./paperWorkType";

export interface ReferenceDate {
  year: string;
  /** 1 to 12, and only when the record says so. */
  month?: number;
  day?: number;
}

export interface Reference {
  type: PaperWorkType;
  title: string;
  authors: AuthorName[];
  /** The record says there are authors it does not name. */
  moreAuthors: boolean;
  date: ReferenceDate | undefined;
  venue: string;
  publisher: string;
  volume: string;
  issue: string;
  pages: string;
  doi: string;
  url: string;
}

const oneLine = (value: string | null | undefined) => (value ?? "").replace(/\s+/g, " ").trim();

/** "2020-05-22", "2020-05" and "2020" in full; from anything else only the year. */
export function parseDate(text: string | null | undefined): ReferenceDate | undefined {
  const value = text?.trim() ?? "";
  const [, year, month, day] = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?(?!\d)/.exec(value) ?? [];
  if (!year) {
    const found = /\d{4}/.exec(value)?.[0];
    return found ? { year: found } : undefined;
  }
  return {
    year,
    ...(Number(month) >= 1 && Number(month) <= 12 && {
      month: Number(month),
      ...(Number(day) >= 1 && Number(day) <= 31 && { day: Number(day) }),
    }),
  };
}

export function toReference(paper: Paper): Reference {
  const authors = (paper.authors ?? []).filter((author) => author.trim());
  const named = authors.filter((author) => author !== MORE_AUTHORS);
  return {
    // Records saved before work types existed are articles.
    type: normalizePaperWorkType(paper.work_type) ?? "journal-article",
    title: oneLine(paper.title) || "Untitled",
    authors: named.map(parseAuthorName),
    moreAuthors: named.length < authors.length,
    date: parseDate(paper.publication_date),
    venue: oneLine(paper.venue),
    publisher: oneLine(paper.publisher),
    volume: oneLine(paper.volume),
    issue: oneLine(paper.issue),
    pages: oneLine(paper.pages),
    doi: oneLine(paper.doi),
    url: oneLine(paper.source_url),
  };
}
