import type { CrossrefPaper } from "../types/database";
import { storedAuthorName } from "./authorName";
import { PaperLookupError } from "./paperLookupError";
import { doisMatch, normalizeDoi } from "./paperUtils";

const CROSSREF_WORKS_BASE = "https://api.crossref.org/works";

interface CrossrefAuthor {
  given?: string;
  family?: string;
  name?: string;
}

interface CrossrefDateParts {
  "date-parts"?: number[][];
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

export function formatCrossrefWork(
  work: CrossrefWork | null | undefined,
): CrossrefPaper | null {
  if (!work) return null;
  const doi = typeof work.DOI === "string" ? work.DOI : "";
  const title = firstString(work.title);
  if (!doi && !title) return null;
  return {
    doi,
    title: title || "Untitled",
    authors:
      work.author?.map(storedAuthorName).filter(Boolean) || [],
    abstract: typeof work.abstract === "string" ? work.abstract : "",
    publicationDate:
      yearFromDateParts(work.published) ?? yearFromDateParts(work.issued),
    publicationDateText:
      dateTextFromDateParts(work.published) ?? dateTextFromDateParts(work.issued),
    sourceUrl: work.URL || (doi ? `https://doi.org/${doi}` : ""),
    containerTitle: firstString(work["container-title"]),
    publisher: work.publisher || "",
    type: work.type || "article",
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
