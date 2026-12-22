/**
 * Production fetch-paper: resolves a DOI via the Crossref public API and returns
 * title, authors, abstract, publication year, container (journal), DOI, and URLs.
 * Non-DOI identifiers are not implemented; extend before calling this production-ready for broader search.
 */
import type { EdgePaperDependencies } from "../_shared/edge-paper-dependencies.ts";
import { readProviderJson } from "../_shared/provider-json.ts";

const APP_USER_AGENT = "ResearchQuest/1.0 (mailto:research@researchquest.app)";
const DEFAULT_TIMEOUT_MS = 8000;
const RATE_LIMIT_MAX_REQUESTS = 30;
const RATE_LIMIT_WINDOW_MS = 60_000;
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

interface CrossrefAuthor {
  given?: string;
  family?: string;
}

interface CrossrefWork {
  DOI?: string;
  title?: string[];
  author?: CrossrefAuthor[];
  abstract?: string;
  published?: {
    "date-parts"?: number[][];
  };
  URL?: string;
  "container-title"?: string[];
  publisher?: string;
  type?: string;
}

interface RateLimitBucket {
  timestamps: number[];
}

interface RateLimitResult {
  allowed: boolean;
  resetAt: number;
}

const rateLimitBuckets = new Map<string, RateLimitBucket>();

function parseAllowedOrigins(readEnv: EdgePaperDependencies["readEnv"]): string[] {
  const configured = readEnv("ALLOWED_ORIGINS");
  if (!configured || !configured.trim()) {
    console.warn(
      `[RQ] ALLOWED_ORIGINS is unset in fetch-paper — CORS falls back to ${[...PRODUCTION_APP_ORIGINS, ...DEFAULT_DEV_ALLOWED_ORIGINS].join(", ")}. ` +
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
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type",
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

async function fetchWithTimeout(
  fetch: typeof globalThis.fetch,
  url: string,
  options: RequestInit = {},
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(url, {
      ...options,
      // The configured provider is the only destination.
      redirect: "error",
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeoutId);
  }
}

function normalizeDoi(doi: string): string {
  let value = doi.trim().toLowerCase();
  value = value.replace(/^https?:\/\/(dx\.)?doi\.org\//, "");
  value = value.replace(/^doi:\s*/, "");
  return value;
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
};

/** One decoding pass: `&amp;lt;` becomes `&lt;`, never `<`. */
function decodeEntitiesOnce(text: string): string {
  return text.replace(/&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-zA-Z]+));/g, (match, dec, hex, name) => {
    if (name) return NAMED_ENTITIES[name] ?? match;
    const code = dec ? Number.parseInt(dec, 10) : Number.parseInt(hex, 16);
    const isControl = code < 32 && code !== 9 && code !== 10 && code !== 13;
    if (code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff) || code === 0 || isControl) return "";
    return String.fromCodePoint(code);
  });
}

const TAG_FRAGMENT = /<[a-zA-Z/!?][^>]*(?:>|$)/g;

/** Remove tag-like fragments until none remain (removal can splice a new one together). */
function stripTags(text: string): string {
  let current = text;
  for (let previous = ""; previous !== current;) {
    previous = current;
    current = current.replace(TAG_FRAGMENT, "");
  }
  return current;
}

/**
 * Provider abstracts are JATS/HTML fragments. Reduce them to plain text with
 * blank-line paragraph breaks. Real markup is stripped from the raw string;
 * the decoded result never contains a tag-like "<x", so it stays inert even if
 * a consumer later renders it as markup. Markup with no text yields "".
 */
export function normalizeAbstract(raw: unknown): string {
  if (typeof raw !== "string") return "";
  let text = raw
    .replace(/<(script|style)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, " ")
    .replace(/<!--[\s\S]*?(?:-->|$)/g, " ")
    .replace(/<\s*br\b[^>]*>/gi, "\n")
    .replace(/<\/\s*(?:[\w-]+:)?(?:p|title|sec|abstract|li|div|h[1-6])\s*>/gi, "\n\n");
  text = stripTags(text);
  // Decoded text is content, not markup: keep every character, but make any
  // "<" that could open a tag inert with a following space ("i<j" -> "i< j").
  text = decodeEntitiesOnce(text).replace(/<(?=[a-zA-Z/!?])/g, "< ");
  return text
    .replace(/[ \t\f\v\u00a0]+/g, " ")
    .split(/\n/)
    .map((line) => line.trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** "YYYY", "YYYY-MM" or "YYYY-MM-DD" from only the parts Crossref supplied. */
function dateTextFromWork(work: CrossrefWork | null | undefined): string | undefined {
  const parts = work?.published?.["date-parts"]?.[0];
  const [year, month, day] = parts ?? [];
  if (!Number.isInteger(year) || year < 1000 || year > 9999) return undefined;
  const text = String(year);
  if (!Number.isInteger(month) || month < 1 || month > 12) return text;
  const withMonth = `${text}-${String(month).padStart(2, "0")}`;
  if (!Number.isInteger(day) || day < 1 || day > 31) return withMonth;
  return `${withMonth}-${String(day).padStart(2, "0")}`;
}

function formatCrossrefWork(work: CrossrefWork | null | undefined) {
  return {
    doi: work?.DOI || "",
    title: work?.title?.[0] || "Untitled",
    authors:
      work?.author?.map((author) =>
        `${author?.given || ""} ${author?.family || ""}`.trim(),
      ) || [],
    abstract: normalizeAbstract(work?.abstract),
    publicationDate: work?.published?.["date-parts"]?.[0]?.[0] || null,
    publicationDateText: dateTextFromWork(work),
    sourceUrl: work?.URL || (work?.DOI ? `https://doi.org/${work.DOI}` : ""),
    containerTitle: work?.["container-title"]?.[0] || "",
    publisher: work?.publisher || "",
    type: work?.type || "article",
  };
}

function jsonResponse(body: unknown, status: number, corsHeaders: HeadersInit) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function checkRateLimit(userId: string): RateLimitResult {
  const now = Date.now();
  const windowStart = now - RATE_LIMIT_WINDOW_MS;
  const key = `fetch-paper:${userId}`;
  const bucket = rateLimitBuckets.get(key) ?? { timestamps: [] };
  bucket.timestamps = bucket.timestamps.filter((timestamp) =>
    timestamp > windowStart
  );

  if (bucket.timestamps.length >= RATE_LIMIT_MAX_REQUESTS) {
    rateLimitBuckets.set(key, bucket);
    return {
      allowed: false,
      resetAt: (bucket.timestamps[0] ?? now) + RATE_LIMIT_WINDOW_MS,
    };
  }

  bucket.timestamps.push(now);
  rateLimitBuckets.set(key, bucket);
  return { allowed: true, resetAt: now + RATE_LIMIT_WINDOW_MS };
}

function retryAfterSeconds(resetAt: number): string {
  return String(Math.max(1, Math.ceil((resetAt - Date.now()) / 1000)));
}

export async function handleFetchPaper(
  req: Request,
  { authenticate, fetch, readEnv }: EdgePaperDependencies,
): Promise<Response> {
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

    const rateLimit = checkRateLimit(userId);
    if (!rateLimit.allowed) {
      return new Response(
        JSON.stringify({
          error: { code: "RATE_LIMITED", message: "Too many requests" },
        }),
        {
          status: 429,
          headers: {
            ...corsHeaders,
            "Content-Type": "application/json",
            "Retry-After": retryAfterSeconds(rateLimit.resetAt),
          },
        },
      );
    }

    const { doi, query, rows, sort, order } = await req.json();

    if ((doi && typeof doi === 'string' && doi.length > 2000) || (query && typeof query === 'string' && query.length > 2000)) {
      return jsonResponse(
        { error: { code: "INVALID_REQUEST", message: "Input exceeds maximum allowed length" } },
        400,
        corsHeaders,
      );
    }

    if (doi) {
      const requestedDoi = normalizeDoi(doi);
      if (!requestedDoi) {
        return jsonResponse(
          { error: { code: "INVALID_REQUEST", message: "Must provide doi or query" } },
          400,
          corsHeaders,
        );
      }
      const crossrefUrl = `https://api.crossref.org/works/${encodeURIComponent(requestedDoi)}`;
      const response = await fetchWithTimeout(fetch, crossrefUrl, {
        headers: {
          Accept: "application/json",
          "User-Agent": APP_USER_AGENT,
        },
      });

      if (!response.ok) {
        return jsonResponse(
          { error: { code: "NOT_FOUND", message: "Paper not found" } },
          404,
          corsHeaders,
        );
      }

      const data = await readProviderJson<{ message?: CrossrefWork }>(response);
      const paper = formatCrossrefWork(data?.message);
      // A provider response without the work's own DOI cannot be verified.
      if (!paper.doi || normalizeDoi(paper.doi) !== requestedDoi) {
        return jsonResponse(
          { error: { code: "NOT_FOUND", message: "Paper not found" } },
          404,
          corsHeaders,
        );
      }
      return jsonResponse({ data: paper }, 200, corsHeaders);
    }

    if (query) {
      const params = new URLSearchParams();
      params.set("query", query);

      const parsedRows = Number(rows);
      params.set(
        "rows",
        Number.isNaN(parsedRows)
          ? "10"
          : Math.min(Math.max(parsedRows, 1), 100).toString(),
      );

      const allowedSorts = new Set([
        "score",
        "published",
        "created",
        "updated",
        "indexed",
      ]);
      const allowedOrders = new Set(["asc", "desc"]);

      if (typeof sort === "string" && allowedSorts.has(sort)) {
        params.set("sort", sort);

        const normalizedOrder = typeof order === "string" ? order.toLowerCase() : "";
        if (allowedOrders.has(normalizedOrder)) {
          params.set("order", normalizedOrder);
        }
      }

      const crossrefUrl = `https://api.crossref.org/works?${params.toString()}`;
      const response = await fetchWithTimeout(fetch, crossrefUrl, {
        headers: {
          Accept: "application/json",
          "User-Agent": APP_USER_AGENT,
        },
      });

      if (!response.ok) {
        return jsonResponse(
          { error: { code: "SEARCH_FAILED", message: "Search failed" } },
          502,
          corsHeaders,
        );
      }

      const data = await readProviderJson<{ message?: { items?: CrossrefWork[] } }>(response);
      const papers = Array.isArray(data?.message?.items)
        ? data.message.items.map(formatCrossrefWork)
        : [];

      return jsonResponse({ data: papers }, 200, corsHeaders);
    }

    return jsonResponse(
      { error: { code: "INVALID_REQUEST", message: "Must provide doi or query" } },
      400,
      corsHeaders,
    );
  } catch (_error) {
    return jsonResponse(
      {
        error: {
          code: "FUNCTION_ERROR",
          message: "An unexpected error occurred during paper fetch.",
        },
      },
      500,
      corsHeaders,
    );
  }
}
