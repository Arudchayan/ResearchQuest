import type { CrossrefPaper, Paper, PaperDraft } from "../types/database";
import { isValidUrl } from "../utils/security";
import type { BibTeXEntry } from "../utils/bibtexParser";
import { normalizePaperWorkType } from "./paperWorkType";
import { parseAuthorName } from "./authorName";
import { cleanCitationKey, cleanLocator } from "./paperFields";

/** Shared DOI shape: `10.<registrant>/<suffix>`, tested after normalization. */
export const DOI_PATTERN = /^10\.\d{4,}\/\S+$/;

/** Lowercase, strip resolver prefixes and a leading `doi:` so spelling variants match. */
export function normalizeDoi(doi: string): string {
  let value = doi.trim().toLowerCase();
  value = value.replace(/^https?:\/\/(dx\.)?doi\.org\//, "");
  value = value.replace(/^doi:\s*/, "");
  return value;
}

export function doisMatch(left: string, right: string): boolean {
  const a = normalizeDoi(left);
  const b = normalizeDoi(right);
  return a.length > 0 && a === b;
}

/** First loaded library paper whose DOI matches after normalization, if any. */
export function findLibraryPaperByDoi<T extends Pick<Paper, "doi">>(
  papers: readonly T[],
  doi: string | null | undefined,
): T | undefined {
  if (!doi?.trim()) return undefined;
  return papers.find((paper) => {
    if (!paper.doi) return false;
    return doisMatch(paper.doi, doi);
  });
}

type PaperIdentity = Pick<Paper, "title" | "authors"> &
  Partial<Pick<Paper, "doi" | "publication_date">>;

const foldText = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/[\p{M}{}]/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

// Records are replaced, not edited, so a key stays right for its object.
const identityKeys = new WeakMap<object, string | null>();

/** Title, first author's family name and year; null unless all three are known. */
function identityKey(paper: PaperIdentity): string | null {
  const known = identityKeys.get(paper);
  if (known !== undefined) return known;
  const title = foldText(paper.title ?? "");
  const family = foldText(parseAuthorName(paper.authors?.[0] ?? "").family);
  const year = paper.publication_date?.slice(0, 4);
  const key = title && family && year ? `${title}|${family}|${year}` : null;
  identityKeys.set(paper, key);
  return key;
}

/**
 * A paper that is probably the same work when DOIs cannot settle it. Two DOIs
 * are compared by `findLibraryPaperByDoi` instead: different ones are different
 * works. A match is only ever a prompt to review, never a reason to merge.
 */
export function findLikelyDuplicate<T extends PaperIdentity>(
  candidate: PaperIdentity,
  papers: readonly T[],
): T | undefined {
  const key = identityKey(candidate);
  if (!key) return undefined;
  return papers.find(
    (paper) => !(candidate.doi?.trim() && paper.doi) && identityKey(paper) === key,
  );
}

export const PAPER_DOI_ALREADY_IN_LIBRARY =
  "This paper (DOI) is already in your library";

function locators({ volume, issue, pages }: CrossrefPaper): Partial<PaperDraft> {
  return Object.fromEntries(
    Object.entries({ volume, issue, pages }).flatMap(([field, raw]) => {
      const value = cleanLocator(raw);
      return value ? [[field, value]] : [];
    }),
  );
}

export const buildPaperPayload = (paper: CrossrefPaper) => {
  const paperData: PaperDraft = {
    title: paper.title,
    authors: Array.isArray(paper.authors) ? paper.authors : [],
  };

  if (paper.doi && paper.doi.trim()) paperData.doi = paper.doi.trim();
  if (paper.sourceUrl && paper.sourceUrl.trim() && isValidUrl(paper.sourceUrl))
    paperData.source_url = paper.sourceUrl.trim();
  if (paper.abstract && paper.abstract.trim())
    paperData.abstract = paper.abstract.trim();
  // Keep exactly the date parts supplied; never invent a month or day.
  const dateText = paper.publicationDateText;
  if (dateText && /^\d{4}(-\d{2}(-\d{2})?)?$/.test(dateText)) {
    paperData.publication_date = dateText;
  } else if (paper.publicationDate) {
    const year = paper.publicationDate.toString();
    // Only mirror clean 4-digit years; omit anything else.
    if (/^\d{4}$/.test(year)) paperData.publication_date = year;
  }
  if (paper.containerTitle && paper.containerTitle.trim())
    paperData.venue = paper.containerTitle.trim();
  if (paper.publisher && paper.publisher.trim())
    paperData.publisher = paper.publisher.trim();
  const workType = normalizePaperWorkType(paper.type);
  if (workType) paperData.work_type = workType;
  Object.assign(paperData, locators(paper));
  paperData.captured_from = paper.registry ?? "crossref";

  return paperData;
};

export const buildPaperPayloadFromBibTeX = (entry: BibTeXEntry) => {
  const paperData: PaperDraft = {
    title: entry.title || "Untitled",
    authors: entry.authors || [],
  };

  if (entry.doi && entry.doi.trim()) paperData.doi = entry.doi.trim();
  if (entry.url && entry.url.trim()) {
    const url = entry.url.trim();
    if (isValidUrl(url)) {
      paperData.source_url = url;
    }
  }
  if (entry.abstract && entry.abstract.trim())
    paperData.abstract = entry.abstract.trim();
  if (entry.year) {
    const year = entry.year.toString();
    // Only mirror clean 4-digit years; omit anything else.
    if (/^\d{4}$/.test(year)) paperData.publication_date = year;
  }
  const venue = (entry.journal || entry.booktitle || "").trim();
  if (venue) paperData.venue = venue;
  if (entry.publisher && entry.publisher.trim())
    paperData.publisher = entry.publisher.trim();
  const workType = normalizePaperWorkType(entry.type);
  if (workType) paperData.work_type = workType;

  const volume = cleanLocator(entry.volume);
  if (volume) paperData.volume = volume;
  const issue = cleanLocator(entry.issue || entry.number);
  if (issue) paperData.issue = issue;
  const pages = cleanLocator(entry.pages);
  if (pages) paperData.pages = pages;
  // RIS entries carry their own key, if any; a BibTeX entry's id is its key.
  const citationKey = cleanCitationKey(entry.risKey ?? entry.id);
  if (citationKey) paperData.citation_key = citationKey;
  paperData.captured_from = entry.risKey === undefined ? "bibtex" : "ris";

  return paperData;
};

/**
 * Split manual author input on semicolons ONLY (a comma may be part of a
 * name: "Doe, John" must survive as one author). Trims, collapses internal
 * whitespace, drops empties, and dedupes preserving first-seen order.
 */
export function parseManualAuthors(input: string): string[] {
  const seen = new Set<string>();
  const authors: string[] = [];
  for (const part of input.split(";")) {
    const name = part.trim().replace(/\s+/g, " ");
    if (!name || seen.has(name)) continue;
    seen.add(name);
    authors.push(name);
  }
  return authors;
}
