import type { ReactNode } from "react";

export interface DeepResearchPaper {
  id?: string;
  title: string;
  year: number | null;
  citationCount: number | null;
  authors: string[];
  abstract: string | null;
  url?: string | null;
  usedForSynthesis?: boolean;
}

export interface DeepResearchClaim {
  text: string;
  sourceIds: string[];
  supported: boolean;
}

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
}

export const DEEP_RESEARCH_HEADING = "### Deep Research Insights";
const PROVENANCE_PREFIX = "**Provenance:** ";

const PROVENANCE_LABELS = {
  ai: "AI synthesis",
  metadata: "Metadata summary (no AI)",
  demo: "Demo (simulated, not real literature results)",
} as const;

export type ResearchProvenanceKind = keyof typeof PROVENANCE_LABELS | "unknown";

function provenanceText(provenance: DeepResearchProvenance): string {
  const provider =
    provenance.mode === "ai" && provenance.synthesisProvider
      ? ` (${provenance.synthesisProvider})`
      : "";
  const source =
    provenance.mode === "demo"
      ? ""
      : ` · ${provenance.retrievalProvider} results retrieved ${provenance.retrievedAt}`;
  return `${PROVENANCE_LABELS[provenance.mode]}${provider}${source}`;
}

function citationFor(id: string, papers: DeepResearchPaper[]): string {
  const url = papers.find((p) => p.id === id)?.url;
  return url ? `[${id}](${url})` : `[${id}]`;
}

/** Markdown-ish block appended to an idea description for one Deep Research run. */
export function formatDeepResearchBlock(result: DeepResearchData): string {
  const papers = result.papers ?? [];
  const provenance: DeepResearchProvenance = result.provenance ?? {
    mode: "metadata",
    synthesisProvider: null,
    retrievalProvider: "semantic_scholar",
    retrievedAt: result.timestamp,
  };

  const claimLines = result.claims?.length
    ? result.claims.map((claim) => {
        const cites = claim.supported
          ? claim.sourceIds.map((id) => citationFor(id, papers)).join(" ")
          : "[unsupported: no matching source]";
        return `${claim.text} ${cites}`.trim();
      })
    : [result.summary];

  const sourceLines = papers.map((p) => {
    const authors = p.authors.slice(0, 2).join(", ");
    const meta = [
      p.year,
      p.citationCount != null ? `${p.citationCount} citations` : null,
    ]
      .filter(Boolean)
      .join(" · ");
    const role =
      p.usedForSynthesis === undefined
        ? ""
        : p.usedForSynthesis
          ? " — used for synthesis"
          : " — returned by search, not used for synthesis";
    const label = p.id ? `[${p.id}] ` : "";
    return `- ${label}"${p.title}"${authors ? ` — ${authors}` : ""}${meta ? ` (${meta})` : ""}${role}${p.url ? ` ${p.url}` : ""}`;
  });

  return (
    `\n\n${DEEP_RESEARCH_HEADING}\n${PROVENANCE_PREFIX}${provenanceText(provenance)}\n\n` +
    `${claimLines.join("\n")}\n\n` +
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

const LINK_PATTERN =
  /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s)]+)/g;

/** Render text with `[label](https://…)` and bare http(s) URLs as safe external links. */
export function linkifyText(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(LINK_PATTERN)) {
    const index = match.index ?? 0;
    if (index > last) nodes.push(text.slice(last, index));
    const href = match[2] ?? match[3] ?? "";
    nodes.push(
      <a
        key={index}
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="text-primary-600 underline dark:text-primary-400"
      >
        {match[1] ?? href}
      </a>,
    );
    last = index + match[0].length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

/** True when a functions.invoke error carries the typed PROVIDER_UNAVAILABLE outcome. */
export async function isProviderUnavailable(error: unknown): Promise<boolean> {
  const context = (error as { context?: unknown } | null)?.context;
  if (!(context instanceof Response)) return false;
  try {
    const body = (await context.clone().json()) as {
      error?: { code?: string };
    };
    return body?.error?.code === "PROVIDER_UNAVAILABLE";
  } catch {
    return false;
  }
}
