import type { EdgePaperDependencies } from "../_shared/edge-paper-dependencies.ts";
import { consumeRateLimit, throttledHeaders } from "../_shared/rateLimit.ts";
import { readProviderJson } from "../_shared/provider-json.ts";

interface SemanticPaper {
  paperId: string;
  title: string;
  abstract: string | null;
  year: number | null;
  citationCount: number | null;
  authors: Array<{ name: string }>;
  fieldsOfStudy: string[] | null;
  externalIds: Record<string, string> | null;
  venue?: string | null;
}

/** Inclusive publication years; null is an open bound. */
interface YearFilter {
  fromYear: number | null;
  toYear: number | null;
}

interface SummaryClaim {
  text: string;
  /** Result ids (e.g. "S1") that exist in the source set. */
  sourceIds: string[];
  /** The claim names a listed source. Its text was not checked against that source. */
  citesListedSource: boolean;
  /**
   * @deprecated Same value as `citesListedSource`, kept for app builds that
   * still read it. It never meant the claim was checked.
   */
  supported: boolean;
}

interface DeepResearchPaper {
  id: string;
  title: string;
  year: number | null;
  citationCount: number | null;
  authors: string[];
  abstract: string | null;
  url: string | null;
  /** How much of the abstract synthesis would read. */
  abstractStatus: "full" | "partial" | "missing";
  /** True when this paper was part of the input the summary was written from. */
  usedForSynthesis: boolean;
  /** The provider's stable identifier, for de-duplication across pages. */
  sourceKey: string | null;
  doi: string | null;
  venue: string | null;
  /** Every reported author; `authors` keeps only what synthesis accepts back. */
  allAuthors: string[];
}

interface DeepResearchResult {
  query: string;
  reasoningSteps: string[];
  summary: string;
  suggestedKeywords: string[];
  timestamp: string;
  /** "results" for a normal search, "no_results" when the provider answered with zero matches. */
  outcome: "results" | "no_results";
  provenance: {
    mode: "ai" | "metadata";
    synthesisProvider: "openai" | null;
    retrievalProvider: "semantic_scholar";
    retrievedAt: string;
  };
  claims: SummaryClaim[];
  papers: DeepResearchPaper[];
  synthesisAvailable: boolean;
  /** The filters this answer was retrieved with. */
  filters: YearFilter;
  offset: number;
  /** Pass back as `offset` for the next page; null when there are no more results. */
  nextOffset: number | null;
}

/** A paper the reader picked from a previous search, sent back for synthesis. */
interface SelectedSource {
  id: string;
  paper: Pick<SemanticPaper, "title" | "abstract" | "year" | "authors">;
}

interface AIClaim {
  text: string;
  sources: string[];
}

interface AISynthesisResult {
  claims: AIClaim[];
  keywords: string[];
}

type SearchOutcome =
  | { ok: true; papers: SemanticPaper[]; nextOffset: number | null }
  | { ok: false; status: number };

/** How much of each abstract synthesis reads. */
const SYNTHESIS_ABSTRACT_CHARS = 300;
/** Papers handed to synthesis; also the "used for synthesis" source set shown to the reader. */
const SYNTHESIS_SOURCE_LIMIT = 6;
const MAX_RETURNED_PAPERS = 8;
/** Semantic Scholar rejects searches where offset + limit exceeds 1000. */
const MAX_OFFSET = 1000 - MAX_RETURNED_PAPERS;

/**
 * One end-to-end budget for the whole request. Each provider stage gets the
 * time that is left (capped by its own timeout) rather than a fresh allowance.
 */
const REQUEST_BUDGET_MS = 24_000;
const RETRIEVAL_TIMEOUT_MS = 12_000;
const SYNTHESIS_TIMEOUT_MS = 15_000;
/** Below this much remaining time a synthesis call cannot realistically complete, so it is not started. */
const MIN_SYNTHESIS_MS = 4_000;
/** Time kept back for building and sending the response after the last stage. */
const RESPONSE_MARGIN_MS = 500;

const APP_USER_AGENT = "ResearchQuest/1.0 (mailto:research@researchquest.app)";
const RATE_LIMIT_MAX_REQUESTS = 10;
const RATE_LIMIT_WINDOW_MS = 60_000;
/** AI summaries one person can ask for in 24 hours, unless the deployment sets its own. */
const DEFAULT_DAILY_AI_LIMIT = 50;
const DAY_MS = 86_400_000;
const DEFAULT_DEV_ALLOWED_ORIGINS = [
  "http://localhost:5173",
  "http://localhost:5174",
  "http://localhost:5175",
  "http://localhost:4173",
  "http://127.0.0.1:5173",
  "http://127.0.0.1:5174",
  "http://127.0.0.1:5175",
  "http://127.0.0.1:4173",
];
const PRODUCTION_APP_ORIGINS = [
  "https://research-quest-wine.vercel.app",
  "https://rq.arudchayan.com",
];

function parseAllowedOrigins(readEnv: EdgePaperDependencies["readEnv"]): string[] {
  const configured = readEnv("ALLOWED_ORIGINS");
  if (!configured || !configured.trim()) {
    console.warn(
      `[RQ] ALLOWED_ORIGINS is unset in deep-research — CORS falls back to ${[...PRODUCTION_APP_ORIGINS, ...DEFAULT_DEV_ALLOWED_ORIGINS].join(", ")}. ` +
        `Set ALLOWED_ORIGINS="https://app.example.com,https://other.example.com" (comma-separated scheme://host) on the deployed functions.`,
    );
    return [...PRODUCTION_APP_ORIGINS, ...DEFAULT_DEV_ALLOWED_ORIGINS];
  }
  return configured
    .split(",")
    .map((origin) => origin.trim().replace(/\/$/, ""))
    .filter(Boolean);
}

function buildCorsHeaders(req: Request, readEnv: EdgePaperDependencies["readEnv"]): HeadersInit {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
  const origin = req.headers.get("Origin");
  const allowed = parseAllowedOrigins(readEnv);

  const allowlist = allowed.length > 0 ? allowed : DEFAULT_DEV_ALLOWED_ORIGINS;
  if (origin && allowlist.includes(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  } else {
    headers["Access-Control-Allow-Origin"] = allowlist[0];
  }

  return headers;
}

function jsonResponse(body: unknown, status: number, corsHeaders: HeadersInit) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function fetchWithTimeout(
  fetch: typeof globalThis.fetch,
  url: string,
  options: RequestInit = {},
  timeoutMs = 12000,
): Promise<Response> {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...options,
      // Never follow a provider redirect, including requests with auth headers.
      redirect: "error",
      signal: controller.signal,
    });
  } finally {
    clearTimeout(id);
  }
}

async function searchSemanticScholar(
  query: string,
  fetch: typeof globalThis.fetch,
  readEnv: EdgePaperDependencies["readEnv"],
  timeoutMs: number,
  { fromYear, toYear }: YearFilter,
  offset: number,
): Promise<SearchOutcome> {
  const fields = "title,abstract,year,citationCount,authors,fieldsOfStudy,externalIds,venue";
  const year = fromYear || toYear ? `&year=${fromYear ?? ""}-${toYear ?? ""}` : "";
  const url = `https://api.semanticscholar.org/graph/v1/paper/search?query=${encodeURIComponent(query)}&fields=${fields}&limit=${MAX_RETURNED_PAPERS}${year}${offset ? `&offset=${offset}` : ""}`;

  const headers: Record<string, string> = {
    Accept: "application/json",
    "User-Agent": APP_USER_AGENT,
  };
  const apiKey = readEnv("SEMANTIC_SCHOLAR_API_KEY");
  if (apiKey) headers["x-api-key"] = apiKey;

  const response = await fetchWithTimeout(fetch, url, { headers }, timeoutMs);
  if (!response.ok) {
    console.error(`[RQ] Semantic Scholar returned ${response.status}`);
    return { ok: false, status: response.status };
  }
  const data = await readProviderJson<{ data?: SemanticPaper[]; next?: number }>(response);
  if (!Array.isArray(data?.data)) return { ok: false, status: 502 };
  const { next } = data;
  return {
    ok: true,
    // The bounds are enforced here too: an undated work cannot be shown to be inside them.
    papers: data.data.filter((p) =>
      (fromYear === null || (p.year !== null && p.year >= fromYear)) &&
      (toYear === null || (p.year !== null && p.year <= toYear))
    ),
    nextOffset: typeof next === "number" && next > offset && next <= MAX_OFFSET ? next : null,
  };
}

/** Undefined when the request carries an unusable year range. */
function parseYears(from: unknown, to: unknown): YearFilter | undefined {
  const bound = (v: unknown) =>
    v === undefined || v === null
      ? null
      : Number.isInteger(v) && (v as number) >= 1000 && (v as number) <= 9999
      ? v as number
      : undefined;
  const fromYear = bound(from);
  const toYear = bound(to);
  if (fromYear === undefined || toYear === undefined) return undefined;
  if (fromYear !== null && toYear !== null && fromYear > toYear) return undefined;
  return { fromYear, toYear };
}

function sourceId(index: number): string {
  return `S${index + 1}`;
}

/**
 * Validate a client-selected source set. It becomes model input, so every
 * field is bounded to what a search response could have returned.
 */
function parseSources(value: unknown): SelectedSource[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_RETURNED_PAPERS) return null;
  const text = (v: unknown, max: number): v is string => typeof v === "string" && v.length <= max;
  const sources: SelectedSource[] = [];
  for (const item of value) {
    const { id, title, abstract, year, authors } = (item ?? {}) as Record<string, unknown>;
    if (
      !text(id, 3) || !/^S[1-9]\d?$/.test(id) || sources.some((s) => s.id === id) ||
      !text(title, 1000) || !(abstract === null || text(abstract, 1000)) ||
      !(year === null || Number.isInteger(year)) ||
      !Array.isArray(authors) || authors.length > 3 || !authors.every((a) => text(a, 200))
    ) {
      return null;
    }
    sources.push({
      id,
      paper: { title, abstract, year: year as number | null, authors: (authors as string[]).map((name) => ({ name })) },
    });
  }
  return sources;
}

function buildPaperContext(papers: SelectedSource["paper"][], ids: string[]): string {
  return papers
    .map((p, i) => {
      const authors = p.authors?.slice(0, 2).map((a) => a.name).join(", ") || "Unknown";
      const abstract = p.abstract
        ? p.abstract.slice(0, SYNTHESIS_ABSTRACT_CHARS) + (p.abstract.length > SYNTHESIS_ABSTRACT_CHARS ? "..." : "")
        : "No abstract available.";
      return `[${ids[i]}] "${p.title}" (${p.year ?? "n.d."}) by ${authors}\n   Abstract: ${abstract}`;
    })
    .join("\n\n");
}

function parseAIJson(content: string): AISynthesisResult | null {
  try {
    const clean = content.replace(/```json\n?/g, "").replace(/```\n?/g, "").trim();
    const parsed = JSON.parse(clean);
    if (!Array.isArray(parsed.keywords)) return null;
    if (Array.isArray(parsed.claims)) {
      const claims = parsed.claims
        .filter((c: unknown): c is { text: string; sources?: unknown } =>
          typeof (c as { text?: unknown })?.text === "string" &&
          (c as { text: string }).text.trim() !== ""
        )
        .map((c: { text: string; sources?: unknown }) => ({
          text: c.text.trim(),
          sources: Array.isArray(c.sources)
            ? c.sources.filter((s): s is string => typeof s === "string")
            : [],
        }));
      return claims.length > 0 ? { claims, keywords: parsed.keywords } : null;
    }
    if (typeof parsed.summary === "string") {
      // Legacy shape: a single summary string with no evidence references.
      return { claims: [{ text: parsed.summary, sources: [] }], keywords: parsed.keywords };
    }
    return null;
  } catch {
    return null;
  }
}

const AI_PROMPT_SUFFIX = `\n\nRespond ONLY with JSON: {"claims": [{"text": "one sentence of the summary", "sources": ["S1", "S3"]}], "keywords": ["keyword1", "keyword2", ...]}. Cite only the source ids shown in brackets (such as S1) that support each claim; use an empty sources list when no listed paper supports it.`;

async function synthesiseWithOpenAI(
  query: string,
  papers: SelectedSource["paper"][],
  ids: string[],
  apiKey: string,
  fetch: typeof globalThis.fetch,
  timeoutMs: number,
): Promise<AISynthesisResult | null> {
  const prompt =
    `You are a research assistant. Based on these papers for the query "${query}", write a concise 3-4 sentence summary of what these abstract excerpts report (do not judge how active the field is), one claim per sentence, covering what they report and the themes they share. Also provide 6-8 specific search keywords.\n\nPapers:\n${buildPaperContext(papers, ids)}` +
    AI_PROMPT_SUFFIX;

  try {
    const response = await fetchWithTimeout(
      fetch,
      "https://api.openai.com/v1/chat/completions",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "gpt-4o-mini",
          messages: [{ role: "user", content: prompt }],
          response_format: { type: "json_object" },
          temperature: 0.3,
          max_tokens: 600,
        }),
      },
      timeoutMs,
    );
    if (!response.ok) return null;
    const data = await readProviderJson<{
      choices?: Array<{ message?: { content?: string } }>;
    }>(response);
    const content = data?.choices?.[0]?.message?.content;
    if (!content) {
      console.error("[ERROR] OpenRouter response missing content");
      return null;
    }
    return parseAIJson(content);
  } catch {
    return null;
  }
}

function summaryClaim(text: string, sourceIds: string[]): SummaryClaim {
  const cites = sourceIds.length > 0;
  return { text, sourceIds, citesListedSource: cites, supported: cites };
}

/** Keep only ids that name a paper actually supplied to synthesis. */
function listedClaims(claims: AIClaim[], knownIds: Set<string>): SummaryClaim[] {
  return claims.map((claim) =>
    summaryClaim(claim.text, [...new Set(claim.sources)].filter((id) => knownIds.has(id)))
  );
}

/** Zero turns AI summaries off. Anything that is not a whole number is ignored. */
function dailyAiLimit(readEnv: EdgePaperDependencies["readEnv"]): number {
  const configured = readEnv("DEEP_RESEARCH_DAILY_AI_LIMIT")?.trim() ?? "";
  return /^\d{1,6}$/.test(configured) ? Number(configured) : DEFAULT_DAILY_AI_LIMIT;
}

function synthesisUnavailable(corsHeaders: HeadersInit) {
  return jsonResponse(
    {
      error: {
        code: "SYNTHESIS_UNAVAILABLE",
        message: "AI synthesis is unavailable right now. Try again in a few minutes.",
      },
    },
    503,
    corsHeaders,
  );
}

function extractKeywords(query: string, papers: SemanticPaper[]): string[] {
  const seen = new Set<string>();
  const add = (w: string) => seen.add(w.toLowerCase());

  query.split(/\s+/).filter((w) => w.length >= 4).forEach(add);
  papers.forEach((p) => p.fieldsOfStudy?.forEach(add));
  papers.slice(0, 4).forEach((p) =>
    p.title.split(/\s+/).forEach((w) => {
      const clean = w.replace(/[^a-zA-Z]/g, "");
      if (clean.length >= 5 && /^[A-Z]/.test(clean)) add(clean);
    })
  );

  return Array.from(seen).slice(0, 8);
}

/**
 * The paper with the highest citation count the provider actually reported.
 * Papers with an unknown count are never ranked (and never treated as zero);
 * null means no count is known, so no "most cited" claim can be made.
 */
function mostCitedPaper(papers: SemanticPaper[]): SemanticPaper | null {
  let best: SemanticPaper | null = null;
  for (const p of papers) {
    if (typeof p.citationCount !== "number" || !Number.isFinite(p.citationCount)) continue;
    if (best === null || p.citationCount > best.citationCount!) best = p;
  }
  return best;
}

function buildFallbackSummary(query: string, papers: SemanticPaper[]): string {
  if (papers.length === 0) {
    return `No papers found on Semantic Scholar for "${query}". Try rephrasing with more specific terminology.`;
  }

  const topPaper = mostCitedPaper(papers);
  const fields = [...new Set(papers.flatMap((p) => p.fieldsOfStudy ?? []))].slice(0, 4).join(", ");
  const years = papers.map((p) => p.year).filter(Boolean) as number[];
  const yearRange = years.length ? ` (${Math.min(...years)}-${Math.max(...years)})` : "";
  const snippet = topPaper?.abstract
    ? " " + topPaper.abstract.slice(0, 200).replace(/\n/g, " ") + "..."
    : "";

  return (
    `Semantic Scholar returned ${papers.length} papers for "${query}"${yearRange}. ` +
    (topPaper
      ? `The most-cited work is "${topPaper.title}" by ${topPaper.authors?.[0]?.name ?? "unknown authors"} ` +
        `(${topPaper.citationCount} citations).`
      : "Citation counts were not reported for these papers.") +
    (fields ? ` Research spans: ${fields}.` : "") +
    snippet
  );
}

export async function handleDeepResearch(
  req: Request,
  { authenticate, fetch, readEnv, sharedLimits, now = Date.now }: EdgePaperDependencies,
): Promise<Response> {
  const deadline = now() + REQUEST_BUDGET_MS;
  const remainingMs = () => deadline - now();
  const corsHeaders = buildCorsHeaders(req, readEnv);

  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return jsonResponse(
        { error: { code: "UNAUTHORIZED", message: "Missing Authorization header" } },
        401,
        corsHeaders,
      );
    }

    const userId = await authenticate(authHeader);
    if (!userId) {
      return jsonResponse(
        { error: { code: "UNAUTHORIZED", message: "Invalid or expired token" } },
        401,
        corsHeaders,
      );
    }

    const rateLimit = await consumeRateLimit(
      sharedLimits,
      `deep-research:${userId}`,
      RATE_LIMIT_MAX_REQUESTS,
      RATE_LIMIT_WINDOW_MS,
    );
    if (!rateLimit.allowed) {
      return jsonResponse(
        { error: { code: "RATE_LIMITED", message: "Too many requests" } },
        429,
        { ...corsHeaders, ...throttledHeaders(rateLimit) },
      );
    }

    const aiLimit = dailyAiLimit(readEnv);
    const openaiKey = aiLimit > 0 ? readEnv("OPENAI_API_KEY") : undefined;
    // Counts attempts, because a failed call to the model can still cost money.
    const countAiRequest = () => consumeRateLimit(sharedLimits, `ai-summary:${userId}`, aiLimit, DAY_MS);

    // `synthesize: false` searches without AI; `sources` synthesises a screened
    // set without searching again. Neither field: search and synthesise at once.
    const { query, synthesize, sources, fromYear, toYear, offset = 0 } = await req.json();
    if (!query || typeof query !== "string" || query.trim() === "") {
      return jsonResponse(
        { error: { code: "INVALID_REQUEST", message: "Query is required and must be a non-empty string" } },
        400,
        corsHeaders,
      );
    }
    if (query.length > 2000) {
      return jsonResponse(
        { error: { code: "INVALID_REQUEST", message: "Query exceeds maximum allowed length" } },
        400,
        corsHeaders,
      );
    }

    const trimmedQuery = query.trim();

    if (sources !== undefined) {
      const selected = parseSources(sources);
      if (!selected) {
        return jsonResponse(
          { error: { code: "INVALID_REQUEST", message: "Sources must be 1 to 8 papers from a search response" } },
          400,
          corsHeaders,
        );
      }
      if (!openaiKey || remainingMs() - RESPONSE_MARGIN_MS < MIN_SYNTHESIS_MS) {
        return synthesisUnavailable(corsHeaders);
      }
      const today = await countAiRequest();
      if (!today.allowed) {
        return jsonResponse(
          { error: { code: "DAILY_LIMIT_REACHED", message: "Daily limit for AI summaries reached" } },
          429,
          { ...corsHeaders, ...throttledHeaders(today) },
        );
      }
      const ids = selected.map((s) => s.id);
      const ai = await synthesiseWithOpenAI(
        trimmedQuery,
        selected.map((s) => s.paper),
        ids,
        openaiKey,
        fetch,
        Math.min(SYNTHESIS_TIMEOUT_MS, remainingMs() - RESPONSE_MARGIN_MS),
      );
      if (!ai) return synthesisUnavailable(corsHeaders);
      return jsonResponse(
        {
          data: {
            stage: "synthesis",
            synthesisProvider: "openai",
            sourceIds: ids,
            claims: listedClaims(ai.claims, new Set(ids)),
            suggestedKeywords: ai.keywords,
          },
        },
        200,
        corsHeaders,
      );
    }

    const filters = parseYears(fromYear, toYear);
    if (!filters) {
      return jsonResponse(
        { error: { code: "INVALID_REQUEST", message: "Publication years must be four-digit years, from no later than through" } },
        400,
        corsHeaders,
      );
    }
    if (!Number.isInteger(offset) || offset < 0 || offset > MAX_OFFSET) {
      return jsonResponse(
        { error: { code: "INVALID_REQUEST", message: "Offset is out of range" } },
        400,
        corsHeaders,
      );
    }

    const searchOnly = synthesize === false;
    const reasoningSteps: string[] = [];

    reasoningSteps.push(`Searching Semantic Scholar for papers on "${trimmedQuery}"`);
    const search = await searchSemanticScholar(
      trimmedQuery,
      fetch,
      readEnv,
      Math.max(1, Math.min(RETRIEVAL_TIMEOUT_MS, remainingMs() - RESPONSE_MARGIN_MS)),
      filters,
      offset,
    );
    const retrievedAt = new Date().toISOString();

    if (!search.ok) {
      // A provider outage is not a zero-result search: report it as unavailable.
      return jsonResponse(
        {
          error: {
            code: "PROVIDER_UNAVAILABLE",
            message: "Semantic Scholar is unavailable right now. Try again in a few minutes.",
          },
        },
        503,
        corsHeaders,
      );
    }

    const papers = search.papers.slice(0, MAX_RETURNED_PAPERS);
    // One explicit source set feeds both synthesis and the sources shown to the reader.
    const sourceSet = papers.slice(0, SYNTHESIS_SOURCE_LIMIT);

    if (papers.length === 0) {
      reasoningSteps.push("Semantic Scholar answered with no matching papers — try rephrasing the query");
    } else {
      const uniqueFields = [...new Set(papers.flatMap((p) => p.fieldsOfStudy ?? []))].length;
      reasoningSteps.push(`Found ${papers.length} papers across ${uniqueFields} research field(s)`);

      const topPaper = mostCitedPaper(papers);
      if (topPaper) {
        reasoningSteps.push(
          `Most cited: "${topPaper.title}"${topPaper.year ? ` (${topPaper.year})` : ""} — ${topPaper.citationCount} citations`,
        );
      }

      // A measured fact only: a handful of search matches cannot show how active a field is.
      const years = papers.map((p) => p.year).filter(Boolean) as number[];
      if (years.length > 0) {
        reasoningSteps.push(`Newest publication year among these results: ${Math.max(...years)}`);
      }
      if (!searchOnly) {
        reasoningSteps.push(
          `Summary source set: ${sourceSet.length} of ${papers.length} papers (${sourceSet.map((_, i) => sourceId(i)).join(", ")})`,
        );
      }
    }

    let aiResult: AISynthesisResult | null = null;

    let synthesisSkipped = false;
    if (!searchOnly && sourceSet.length > 0 && openaiKey) {
      if (remainingMs() - RESPONSE_MARGIN_MS < MIN_SYNTHESIS_MS) {
        // A call that cannot finish inside the request deadline is not started:
        // the retrieved papers are returned with the metadata summary instead.
        synthesisSkipped = true;
        reasoningSteps.push(
          "AI synthesis skipped — not enough time left in the request budget; using metadata-based synthesis",
        );
      } else if (!(await countAiRequest()).allowed) {
        synthesisSkipped = true;
        reasoningSteps.push(
          "AI synthesis skipped — daily limit for AI summaries reached; using metadata-based synthesis",
        );
      } else {
        reasoningSteps.push("Synthesising research landscape with OpenAI");
        aiResult = await synthesiseWithOpenAI(
          trimmedQuery,
          sourceSet,
          sourceSet.map((_, i) => sourceId(i)),
          openaiKey,
          fetch,
          Math.min(SYNTHESIS_TIMEOUT_MS, remainingMs() - RESPONSE_MARGIN_MS),
        );
      }
    }

    if (aiResult) {
      reasoningSteps.push("AI synthesis complete — summary and keywords generated from paper abstracts");
    } else if (!searchOnly && sourceSet.length > 0 && openaiKey && !synthesisSkipped) {
      reasoningSteps.push("AI synthesis unavailable — using metadata-based synthesis");
    }

    const knownIds = new Set(sourceSet.map((_, i) => sourceId(i)));
    const claims: SummaryClaim[] = aiResult ? listedClaims(aiResult.claims, knownIds) : [];
    const summary = aiResult
      ? claims.map((claim) => claim.text).join(" ")
      : buildFallbackSummary(trimmedQuery, sourceSet);
    if (!aiResult && sourceSet.length > 0) {
      claims.push(summaryClaim(summary, [...knownIds]));
    }
    const suggestedKeywords = aiResult ? aiResult.keywords : extractKeywords(trimmedQuery, sourceSet);

    if (!searchOnly && !aiResult && sourceSet.length > 0) {
      reasoningSteps.push("Extracted keywords from paper titles, fields of study, and query terms");
    }

    const result: DeepResearchResult = {
      query: trimmedQuery,
      reasoningSteps,
      summary,
      suggestedKeywords,
      timestamp: retrievedAt,
      outcome: papers.length === 0 ? "no_results" : "results",
      provenance: {
        mode: aiResult ? "ai" : "metadata",
        synthesisProvider: aiResult ? "openai" : null,
        retrievalProvider: "semantic_scholar",
        retrievedAt,
      },
      claims,
      synthesisAvailable: Boolean(openaiKey),
      filters,
      offset,
      nextOffset: search.nextOffset,
      papers: papers.map((p, i) => ({
        id: sourceId(i),
        title: p.title,
        year: p.year ?? null,
        citationCount: p.citationCount ?? null,
        authors: p.authors?.slice(0, 3).map((a) => a.name) ?? [],
        abstract: p.abstract ? p.abstract.slice(0, 400) : null,
        abstractStatus: !p.abstract
          ? "missing"
          : p.abstract.length > SYNTHESIS_ABSTRACT_CHARS ? "partial" : "full",
        url: p.paperId
          ? `https://www.semanticscholar.org/paper/${encodeURIComponent(p.paperId)}`
          : null,
        usedForSynthesis: !searchOnly && i < sourceSet.length,
        sourceKey: p.paperId || null,
        doi: p.externalIds?.DOI || null,
        venue: p.venue || null,
        allAuthors: p.authors?.slice(0, 100).map((a) => a.name) ?? [],
      })),
    };

    return jsonResponse({ data: result }, 200, corsHeaders);
  } catch (_error) {
    console.error("[RQ] deep-research unexpected error:", _error);
    return jsonResponse(
      { error: { code: "FUNCTION_ERROR", message: "An unexpected error occurred during deep research processing." } },
      500,
      corsHeaders,
    );
  }
}
