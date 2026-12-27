import type { CrossrefPaper, PaperNotice } from "../types/database";
import { storedAuthorName } from "./authorName";
import { PaperLookupError } from "./paperLookupError";
import { doisMatch, normalizeDoi } from "./paperUtils";

const CROSSREF_WORKS_BASE = "https://api.crossref.org/works";

interface CrossrefAuthor {
  given?: string;
  family?: string;
  name?: string;
  suffix?: string;
}

interface CrossrefDateParts {
  "date-parts"?: number[][];
}

interface CrossrefUpdate {
  DOI?: string;
  type?: string;
  updated?: CrossrefDateParts;
}

interface CrossrefWork {
  DOI?: string;
  title?: string[] | string;
  author?: CrossrefAuthor[];
  abstract?: string;
  published?: CrossrefDateParts;
  issued?: CrossrefDateParts;
  URL?: string;
  "container-title"?: string[] | string;
  publisher?: string;
  type?: string;
  subtitle?: string[] | string;
  volume?: string;
  issue?: string;
  "journal-issue"?: { issue?: string };
  page?: string;
  "article-number"?: string;
  "updated-by"?: CrossrefUpdate[];
  "update-to"?: CrossrefUpdate[];
}

// This mapping mirrors the fetch-paper Edge function, which cannot share code
// with the app; one fixture checks both.

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
};

/** Only markup publishers are known to deposit; "x<y" in a title is text. */
const TITLE_MARKUP =
  /<!--[\s\S]*?-->|<\/?(?:(?:mml|jats):[\w-]+|i|b|em|strong|sub|sup|sc|scp|ovl|u|tt|p|br|italic|bold|span|font|inf|math|m[ions]|mrow|mtext|msub|msup|mfrac)(?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*\s*\/?>/gi;

/** A title or abstract as plain text: publishers deposit markup and entities. */
function cleanText(raw: unknown, markup: RegExp = TITLE_MARKUP): string {
  if (typeof raw !== "string") return "";
  let text = raw;
  for (let previous = ""; previous !== text;) {
    previous = text;
    text = text.replace(markup, "");
  }
  return text
    .replace(/&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-zA-Z]+));/g, (match, dec, hex, name) => {
      if (name) return NAMED_ENTITIES[name] ?? match;
      const code = dec ? Number.parseInt(dec, 10) : Number.parseInt(hex, 16);
      return code >= 32 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : "";
    })
    .replace(/\s+/g, " ")
    .trim();
}

function fullTitle(title: unknown, subtitle: unknown): string {
  const main = cleanText(firstString(title));
  const sub = cleanText(firstString(subtitle));
  if (!main || !sub || main.toLowerCase().includes(sub.toLowerCase())) return main;
  return /[:?!.]$/.test(main) ? `${main} ${sub}` : `${main}: ${sub}`;
}

function authorName(author: CrossrefAuthor): string {
  const given = author.given?.trim();
  const family = author.family?.trim();
  const suffix = author.suffix?.trim() ?? "";
  if (given && family && /^(?:jr\.?|sr\.?|ii|iii|iv)$/i.test(suffix)) return `${family}, ${suffix}, ${given}`;
  return storedAuthorName(author);
}

const NOTICE_TYPES: Record<string, PaperNotice["type"]> = {
  retraction: "retraction",
  withdrawal: "retraction",
  removal: "retraction",
  expression_of_concern: "expression-of-concern",
  correction: "correction",
  corrigendum: "correction",
  erratum: "correction",
  addendum: "correction",
  partial_retraction: "partial-retraction",
};

function paperNotices(work: CrossrefWork): PaperNotice[] {
  const own = normalizeDoi(work.DOI ?? "");
  const found = new Map<string, PaperNotice>();
  /** When each target was last reinstated; an undated reinstatement wins. */
  const reinstated = new Map<PaperNotice["about"], string>();
  const read = (updates: CrossrefUpdate[] | undefined, listsTargets: boolean) => {
    for (const update of Array.isArray(updates) ? updates : []) {
      const kind = (update.type ?? "").toLowerCase().replace(/-/g, "_");
      const type = Object.prototype.hasOwnProperty.call(NOTICE_TYPES, kind) ? NOTICE_TYPES[kind] : undefined;
      const doi = update.DOI ?? "";
      const about = listsTargets && normalizeDoi(doi) !== own ? "other-work" : "this-work";
      const date = dateTextFromDateParts(update.updated);
      if (kind === "reinstatement") {
        const when = date ?? "9999";
        if (when > (reinstated.get(about) ?? "")) reinstated.set(about, when);
      }
      if (!type) continue;
      found.set(`${type} ${about} ${normalizeDoi(doi)}`, { type, about, doi, ...(date && { date }) });
    }
  };
  read(work["updated-by"], false);
  read(work["update-to"], true);
  const marked = /^(?:retracted|withdrawn)(?: article)?\s*:/i.test(cleanText(firstString(work.title)));
  for (const [key, notice] of found) {
    const lifted = reinstated.get(notice.about);
    const retracts = notice.type === "retraction" || notice.type === "partial-retraction";
    if (retracts && lifted && (notice.date ?? "") <= lifted) found.delete(key);
  }
  if (marked && !reinstated.has("this-work") && ![...found.values()].some((n) => n.type === "retraction" && n.about === "this-work")) {
    found.set("title", { type: "retraction", about: "this-work", doi: "" });
  }
  return [...found.values()];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function firstString(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && typeof value[0] === "string") return value[0];
  return "";
}

function yearFromDateParts(value: unknown): number | null {
  if (!isRecord(value) || !Array.isArray(value["date-parts"])) return null;
  const year = value["date-parts"][0]?.[0];
  return typeof year === "number" && Number.isFinite(year) ? year : null;
}

/** "YYYY", "YYYY-MM" or "YYYY-MM-DD" from only the parts Crossref supplied. */
function dateTextFromDateParts(value: unknown): string | undefined {
  if (!isRecord(value) || !Array.isArray(value["date-parts"])) return undefined;
  const [year, month, day] = value["date-parts"][0] ?? [];
  if (!Number.isInteger(year) || year < 1000 || year > 9999) return undefined;
  const text = String(year);
  if (!Number.isInteger(month) || month < 1 || month > 12) return text;
  const withMonth = `${text}-${String(month).padStart(2, "0")}`;
  if (!Number.isInteger(day) || day < 1 || day > 31) return withMonth;
  return `${withMonth}-${String(day).padStart(2, "0")}`;
}

export function buildCrossrefWorkUrl(doi: string): string {
  return `${CROSSREF_WORKS_BASE}/${encodeURIComponent(normalizeDoi(doi))}`;
}

/** Absent details stay absent rather than becoming empty strings. */
function optionalDetails(work: CrossrefWork): Pick<CrossrefPaper, "volume" | "issue" | "pages" | "notices"> {
  const volume = cleanText(work.volume);
  const issue = cleanText(work.issue ?? work["journal-issue"]?.issue);
  const pages = cleanText(work.page ?? work["article-number"]);
  const notices = paperNotices(work);
  return {
    ...(volume && { volume }),
    ...(issue && { issue }),
    ...(pages && { pages }),
    ...(notices.length && { notices }),
  };
}

export function formatCrossrefWork(
  work: CrossrefWork | null | undefined,
): CrossrefPaper | null {
  if (!work) return null;
  const doi = typeof work.DOI === "string" ? work.DOI : "";
  const title = fullTitle(work.title, work.subtitle);
  if (!doi && !title) return null;
  return {
    doi,
    title: title || "Untitled",
    authors:
      work.author?.map(authorName).filter(Boolean) || [],
    abstract: cleanText(work.abstract, /<[a-zA-Z/!?][^>]*(?:>|$)/g),
    publicationDate:
      yearFromDateParts(work.published) ?? yearFromDateParts(work.issued),
    publicationDateText:
      dateTextFromDateParts(work.published) ?? dateTextFromDateParts(work.issued),
    sourceUrl: work.URL || (doi ? `https://doi.org/${doi}` : ""),
    containerTitle: cleanText(firstString(work["container-title"])),
    publisher: cleanText(work.publisher),
    type: work.type || "article",
    ...optionalDetails(work),
  };
}

function extractCrossrefWork(payload: unknown): CrossrefWork | null {
  if (!isRecord(payload)) return null;
  if (isRecord(payload.message)) {
    return payload.message as CrossrefWork;
  }
  if (typeof payload.DOI === "string" || payload.title != null) {
    return payload as CrossrefWork;
  }
  return null;
}

/**
 * Resolves to null only when Crossref has no work for the DOI. An outage or an
 * unreadable answer throws `PaperLookupError` instead.
 */
export async function lookupDoiFromCrossref(
  doi: string,
  fetchFn: typeof fetch = fetch,
): Promise<CrossrefPaper | null> {
  const requestedDoi = normalizeDoi(doi);
  if (!requestedDoi) return null;

  let response: Response;
  try {
    response = await fetchFn(buildCrossrefWorkUrl(requestedDoi), {
      headers: { Accept: "application/json" },
    });
  } catch {
    throw new PaperLookupError("PROVIDER_UNAVAILABLE");
  }
  if (response.status === 404) return null;
  if (!response.ok) throw new PaperLookupError("PROVIDER_UNAVAILABLE");

  const payload: unknown = await response.json().catch(() => null);
  const paper = formatCrossrefWork(extractCrossrefWork(payload));
  if (!paper) throw new PaperLookupError("PROVIDER_INVALID_RESPONSE");
  if (paper.doi && !doisMatch(paper.doi, requestedDoi)) return null;
  return paper;
}
