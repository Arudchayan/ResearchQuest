import type { PaperDraft } from "../types/database";
import { DOI_PATTERN, normalizeDoi } from "./paperUtils";
import type { DeepResearchData, DeepResearchPaper, YearFilter } from "./deepResearch";

/** Keeps the `S<n>` labels within what synthesis accepts, and the list readable. */
export const MAX_LOADED_SOURCES = 96;

export interface YearErrors {
  from?: string;
  to?: string;
}

/** Both bounds are optional; blank means open. */
export function parseYearRange(from: string, to: string): { years: Partial<YearFilter> } | { errors: YearErrors } {
  const errors: YearErrors = {};
  const years: Partial<YearFilter> = {};
  const read = (text: string, key: keyof YearFilter, field: keyof YearErrors) => {
    const value = text.trim();
    if (!value) return;
    if (/^[1-9]\d{3}$/.test(value)) years[key] = Number(value);
    else errors[field] = "Enter a four-digit year.";
  };
  read(from, "fromYear", "from");
  read(to, "toYear", "to");
  if (years.fromYear && years.toYear && years.fromYear > years.toYear) {
    errors.to = "Through year must not be before the from year.";
  }
  return errors.from || errors.to ? { errors } : { years };
}

const sourceKeyOf = (paper: DeepResearchPaper) => paper.sourceKey ?? paper.url ?? paper.title;

const pageRecord = (page: DeepResearchData, papers: DeepResearchPaper[]) => ({
  offset: page.offset ?? 0,
  retrievedAt: page.provenance?.retrievedAt ?? page.timestamp,
  sourceIds: papers.map((p) => p.id ?? ""),
});

export function firstPage(page: DeepResearchData, requested: Partial<YearFilter>): DeepResearchData {
  return { ...page, requested, pages: [pageRecord(page, page.papers ?? [])] };
}

/** Appends the works not already listed, relabelled so every source id stays unique. */
export function addPage(found: DeepResearchData, page: DeepResearchData) {
  const papers = found.papers ?? [];
  const seen = new Set(papers.map(sourceKeyOf));
  const added: DeepResearchPaper[] = [];
  for (const paper of page.papers ?? []) {
    const key = sourceKeyOf(paper);
    if (seen.has(key) || papers.length + added.length >= MAX_LOADED_SOURCES) continue;
    seen.add(key);
    added.push({ ...paper, id: `S${papers.length + added.length + 1}`, usedForSynthesis: false });
  }
  const next: DeepResearchData = {
    ...found,
    papers: [...papers, ...added],
    nextOffset: page.nextOffset ?? null,
    pages: [...(found.pages ?? []), pageRecord(page, added)],
  };
  return { found: next, added };
}

/** A paper record from the metadata a search returned; nothing is invented. */
export function paperDraftFrom(paper: DeepResearchPaper): PaperDraft {
  const draft: PaperDraft = {
    title: paper.title,
    authors: paper.allAuthors ?? paper.authors,
    captured_from: "deep-research",
  };
  const doi = normalizeDoi(paper.doi ?? "");
  if (DOI_PATTERN.test(doi)) draft.doi = doi;
  if (paper.url) draft.source_url = paper.url;
  // The search returns at most 400 characters of an abstract: mark a cut one.
  if (paper.abstract) draft.abstract = paper.abstract.length >= 400 ? `${paper.abstract}…` : paper.abstract;
  if (paper.year) draft.publication_date = String(paper.year);
  if (paper.venue) draft.venue = paper.venue;
  return draft;
}

const receiptResult = (p: DeepResearchPaper, selected: ReadonlySet<string | undefined>) => ({
  label: p.id,
  sourceId: p.sourceKey ?? p.url?.split("/").pop() ?? null,
  doi: p.doi ?? null,
  title: p.title,
  year: p.year,
  url: p.url ?? null,
  selected: selected.has(p.id),
});

/** How the list was retrieved: provider, time, filters and pages. */
function receiptRetrieval(found: DeepResearchData) {
  const provenance = found.provenance;
  return {
    query: found.query,
    retrievedAt: provenance?.retrievedAt ?? found.timestamp,
    retrievalProvider: provenance?.retrievalProvider ?? null,
    simulated: provenance?.mode === "demo",
    // `applied` is null when the search service could not filter.
    filters: { requested: found.requested ?? {}, applied: found.filters ?? null },
    pages: found.pages ?? [],
    moreResultsAvailable: found.nextOffset === undefined ? null : found.nextOffset !== null,
  };
}

/** A portable record of one search. The idea's own words are left out unless asked for. */
export function buildSearchReceipt(
  found: DeepResearchData,
  draft: DeepResearchData,
  idea?: { title: string; description?: string | null },
) {
  const selected = new Set(draft.papers?.map((p) => p.id));
  const { mode = "unknown", synthesisProvider = null } = draft.provenance ?? {};
  return {
    format: "researchquest.search-receipt",
    version: 2,
    ...receiptRetrieval(found),
    results: (found.papers ?? []).map((p) => receiptResult(p, selected)),
    synthesis: { mode, provider: synthesisProvider },
    // Claims exist only when a synthesis ran.
    ...(draft.claims?.length
      ? {
          generated: {
            checkedAgainstSources: false,
            // Picked field by field: older search services also send a `supported` flag.
            claims: draft.claims.map(({ text, sourceIds }) => ({ text, sourceIds })),
            keywords: draft.suggestedKeywords,
          },
        }
      : {}),
    ...(idea ? { idea: { title: idea.title, description: idea.description ?? "" } } : {}),
  };
}
