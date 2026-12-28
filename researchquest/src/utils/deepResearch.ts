export interface DeepResearchPaper {
  id?: string;
  title: string;
  year: number | null;
  citationCount: number | null;
  authors: string[];
  abstract: string | null;
  url?: string | null;
  abstractStatus?: "full" | "partial" | "missing";
  usedForSynthesis?: boolean;
  /** Absent from search services that predate paging. */
  sourceKey?: string | null;
  doi?: string | null;
  venue?: string | null;
  allAuthors?: string[];
}

export interface YearFilter {
  fromYear: number | null;
  toYear: number | null;
}

/** `sourceIds` is what the claim cites; nothing checks that the source says it. */
export interface DeepResearchClaim {
  text: string;
  sourceIds: string[];
}

export const CLAIMS_NOT_CHECKED =
  "Claims were not checked against the text of the sources. A source label shows what was cited, not that the source says it.";

export interface DeepResearchProvenance {
  mode: "ai" | "metadata" | "demo";
  synthesisProvider: string | null;
  retrievalProvider: string;
  retrievedAt: string;
}

export interface DeepResearchData {
  query: string;
  reasoningSteps: string[];
  summary: string;
  suggestedKeywords: string[];
  timestamp: string;
  outcome?: "results" | "no_results";
  provenance?: DeepResearchProvenance;
  claims?: DeepResearchClaim[];
  papers?: DeepResearchPaper[];
  /** Whether the server can synthesise a screened source set. */
  synthesisAvailable?: boolean;
  /** Echoed by the server; absent when it cannot filter or page. */
  filters?: YearFilter;
  offset?: number;
  nextOffset?: number | null;
  /** The range the reader asked for, and what each loaded page added. */
  requested?: Partial<YearFilter>;
  pages?: { offset: number; retrievedAt: string; sourceIds: string[] }[];
  /** Set when the reader screened the search results before saving. */
  screening?: { returned: number };
}

/** The server's answer for a synthesis over an explicit source set. */
export interface DeepResearchSynthesis {
  stage: "synthesis";
  synthesisProvider: string;
  sourceIds: string[];
  claims: DeepResearchClaim[];
  suggestedKeywords: string[];
}

/** What a synthesis request sends for each selected paper: nothing beyond the model's input. */
export function synthesisSources(papers: DeepResearchPaper[]) {
  return papers.map(({ id, title, abstract, year, authors }) => ({ id, title, abstract, year, authors }));
}

/** The report for the papers the reader kept, with or without a synthesis over them. */
export function buildReviewDraft(
  search: DeepResearchData,
  papers: DeepResearchPaper[],
  synthesis: DeepResearchSynthesis | null,
): DeepResearchData {
  const demo = search.provenance?.mode === "demo";
  const ids = papers.map((p) => p.id).join(", ");
  return {
    ...search,
    summary: synthesis
      ? synthesis.claims.map((claim) => claim.text).join(" ")
      : `Source list from a literature search for "${search.query}". No AI synthesis was run.`,
    claims: synthesis?.claims ?? [],
    suggestedKeywords: synthesis?.suggestedKeywords ?? search.suggestedKeywords,
    reasoningSteps: synthesis
      ? [...search.reasoningSteps, `Synthesised ${papers.length} selected source(s): ${ids}`]
      : search.reasoningSteps,
    provenance: search.provenance && {
      ...search.provenance,
      mode: demo ? "demo" : synthesis ? "ai" : "metadata",
      synthesisProvider: demo ? null : (synthesis?.synthesisProvider ?? null),
    },
    papers: papers.map((p) => ({ ...p, usedForSynthesis: synthesis ? true : undefined })),
    screening: { returned: search.papers?.length ?? papers.length },
  };
}

/** The effective year range in words, or "" for none. */
export function formatYears(filters: Partial<YearFilter> | undefined): string {
  const { fromYear, toYear } = filters ?? {};
  if (fromYear && toYear) return `published ${fromYear}–${toYear}`;
  if (fromYear) return `published ${fromYear} or later`;
  return toYear ? `published ${toYear} or earlier` : "";
}

export const DEEP_RESEARCH_HEADING = "### Deep Research Insights";
const PROVENANCE_PREFIX = "**Provenance:** ";

const PROVENANCE_LABELS = {
  ai: "AI synthesis",
  metadata: "Metadata summary (no AI)",
  demo: "Demo (simulated, not real literature results)",
} as const;

export type ResearchProvenanceKind = keyof typeof PROVENANCE_LABELS | "unknown";

function provenanceText(provenance: DeepResearchProvenance, years: string): string {
  const provider =
    provenance.mode === "ai" && provenance.synthesisProvider
      ? ` (${provenance.synthesisProvider})`
      : "";
  const source =
    provenance.mode === "demo"
      ? ""
      : ` · ${provenance.retrievalProvider} results retrieved ${provenance.retrievedAt}`;
  return `${PROVENANCE_LABELS[provenance.mode]}${provider}${source}${years && ` · ${years}`}`;
}

function citationFor(id: string, papers: DeepResearchPaper[]): string {
  const url = papers.find((p) => p.id === id)?.url;
  return url ? `[${id}](${url})` : `[${id}]`;
}

export type ResearchSort = "relevance" | "year" | "citations";

/**
 * A view order only. Unknown values go last and ties keep the provider's
 * relevance order.
 */
export function sortSources(papers: DeepResearchPaper[], sort: ResearchSort): DeepResearchPaper[] {
  if (sort === "relevance") return papers;
  const value = (p: DeepResearchPaper) => (sort === "year" ? p.year : p.citationCount) ?? -1;
  return [...papers].sort((a, b) => value(b) - value(a));
}

/** Authors, year and citations, naming what the provider did not report. */
export function paperMeta(paper: DeepResearchPaper, maxAuthors: number): string[] {
  return [
    paper.authors.slice(0, maxAuthors).join(", ") || "unknown authors",
    paper.year ? String(paper.year) : "year unknown",
    paper.citationCount != null ? `${paper.citationCount} citations` : "citations unknown",
  ];
}

/** What an AI summary of these papers can rest on: abstract excerpts, never full texts. */
export function evidenceBasis(papers: DeepResearchPaper[]): string {
  const count = (status: DeepResearchPaper["abstractStatus"]) =>
    papers.filter((p) => (p.abstractStatus ?? (p.abstract ? "full" : "missing")) === status).length;
  if (count("missing") === papers.length) {
    return `titles and source details only: none of the ${papers.length} source(s) had an abstract, and no full text was read.`;
  }
  return (
    `abstracts only, no full texts. Of ${papers.length} source(s): ` +
    `${count("full")} complete abstract(s), ${count("partial")} cut off at 300 characters, ` +
    `${count("missing")} with no abstract.`
  );
}

/** Markdown-ish block appended to an idea description for one Deep Research run. */
export function formatDeepResearchBlock(result: DeepResearchData): string {
  const papers = result.papers ?? [];
  const provenance = result.provenance
    ? provenanceText(result.provenance, formatYears(result.filters))
    : "Provenance unavailable";

  const claimLines = result.claims?.length
    ? result.claims.map((claim) => {
        const cites = claim.sourceIds.length
          ? claim.sourceIds.map((id) => citationFor(id, papers)).join(" ")
          : "[no source cited]";
        return `${claim.text} ${cites}`.trim();
      })
    : [result.summary];

  const sourceLines = papers.map((p) => {
    const [authors, year, citations] = paperMeta(p, 2);
    const role =
      p.usedForSynthesis === undefined
        ? ""
        : p.usedForSynthesis
          ? " — used for synthesis"
          : " — returned by search, not used for synthesis";
    const label = p.id ? `[${p.id}] ` : "";
    return `- ${label}"${p.title}" — ${authors} (${year} · ${citations})${role}${p.url ? ` ${p.url}` : ""}`;
  });

  // A metadata summary is assembled from provider fields, not written by a model.
  const unchecked =
    result.claims?.length && result.provenance?.mode !== "metadata" ? `${CLAIMS_NOT_CHECKED}\n\n` : "";

  const excluded = result.screening ? result.screening.returned - papers.length : 0;
  const read = papers.some((p) => p.usedForSynthesis) ? "AI read " : "no AI reading; search returned ";
  const basis = result.screening ? `**Evidence basis:** ${read}${evidenceBasis(papers)}\n` : "";
  const selection = result.screening
    ? `${basis}**Source selection:** ${papers.length} of ${result.screening.returned} returned sources (${papers.map((p) => p.id).join(", ")})` +
      (excluded > 0 ? `; ${excluded} excluded during screening.\n\n` : ".\n\n")
    : "";

  return (
    `\n\n${DEEP_RESEARCH_HEADING}\n${PROVENANCE_PREFIX}${provenance}\n\n` +
    unchecked +
    `${claimLines.join("\n")}\n\n` +
    selection +
    `**Suggested Keywords:** ${result.suggestedKeywords?.join(", ")}\n\n` +
    `**Reasoning Steps:**\n${result.reasoningSteps?.map((step, i) => `${i + 1}. ${step}`).join("\n")}` +
    (sourceLines.length ? `\n\n**Sources:**\n${sourceLines.join("\n")}` : "")
  );
}

export interface ResearchProvenanceEntry {
  kind: ResearchProvenanceKind;
  label: string;
}

/** Report how each Deep Research block in a description was produced. */
export function readResearchProvenance(
  description: string,
): ResearchProvenanceEntry[] {
  const entries: ResearchProvenanceEntry[] = [];
  const blocks = description.split(DEEP_RESEARCH_HEADING).slice(1);
  for (const block of blocks) {
    const nextHeading = block.search(/\n#{1,3} /);
    const body = nextHeading === -1 ? block : block.slice(0, nextHeading);
    const line = body.split("\n").find((l) => l.startsWith(PROVENANCE_PREFIX));
    if (!line) {
      entries.push({
        kind: "unknown",
        label:
          "Provenance unavailable (saved before synthesis details were recorded)",
      });
      continue;
    }
    const label = line.slice(PROVENANCE_PREFIX.length).trim();
    const kind =
      (
        Object.keys(PROVENANCE_LABELS) as Array<keyof typeof PROVENANCE_LABELS>
      ).find((k) => label.startsWith(PROVENANCE_LABELS[k])) ?? "unknown";
    entries.push({ kind, label });
  }
  return entries;
}

/** The typed error code carried by a functions.invoke error, if any. */
export async function readResearchErrorCode(error: unknown): Promise<string | undefined> {
  const context = (error as { context?: unknown } | null)?.context;
  if (!(context instanceof Response)) return undefined;
  try {
    const body = (await context.clone().json()) as {
      error?: { code?: string };
    };
    return body?.error?.code;
  } catch {
    return undefined;
  }
}
