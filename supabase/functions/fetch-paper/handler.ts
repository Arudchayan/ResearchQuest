/**
 * Production fetch-paper: resolves a DOI via the Crossref public API and returns
 * bibliographic details plus any retraction or correction notices.
 * DOIs registered with DataCite (arXiv, Zenodo and others) are read there.
 * Non-DOI identifiers are not implemented; extend before calling this production-ready for broader search.
 */
import type { EdgePaperDependencies } from "../_shared/edge-paper-dependencies.ts";
import { readProviderJson } from "../_shared/provider-json.ts";

const APP_USER_AGENT = "ResearchQuest/1.0 (mailto:research@researchquest.app)";
const DEFAULT_TIMEOUT_MS = 8000;
const RATE_LIMIT_MAX_REQUESTS = 30;
const RATE_LIMIT_WINDOW_MS = 60_000;
// Crossref refuses larger offsets.
const MAX_OFFSET = 10_000;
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
  name?: string;
  suffix?: string;
}

interface CrossrefUpdate {
  DOI?: string;
  type?: string;
  updated?: { "date-parts"?: number[][] };
}

interface CrossrefWork {
  DOI?: string;
  title?: string[];
  author?: CrossrefAuthor[];
  abstract?: string;
  issued?: { "date-parts"?: number[][] };
  published?: {
    "date-parts"?: number[][];
  };
  URL?: string;
  "container-title"?: string[];
  publisher?: string;
  type?: string;
  subtitle?: string[];
  volume?: string;
  issue?: string;
  "journal-issue"?: { issue?: string };
  page?: string;
  "article-number"?: string;
  /** Notices published about this work. */
  "updated-by"?: CrossrefUpdate[];
  /** Works this record is a notice about. */
  "update-to"?: CrossrefUpdate[];
}

interface PaperNotice {
  type: "retraction" | "partial-retraction" | "expression-of-concern" | "correction";
  /** "other-work" means the looked-up record is itself the notice. */
  about: "this-work" | "other-work";
  /** The notice's DOI, or for "other-work" the DOI it is about. */
  doi: string;
  date?: string;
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

/**
 * Why Crossref gave no usable answer. Neither means "no such work": "unavailable"
 * is worth retrying, "invalid" is an answer this function cannot read.
 */
class ProviderFailure extends Error {
  constructor(
    readonly kind: "unavailable" | "invalid",
    readonly provider = "Crossref",
  ) {
    super(`${provider} response ${kind}`);
  }
}

const PROVIDER_FAILURES = {
  unavailable: {
    status: 503,
    code: "PROVIDER_UNAVAILABLE",
    message: "is unavailable right now. Try again in a few minutes.",
  },
  invalid: {
    status: 502,
    code: "PROVIDER_INVALID_RESPONSE",
    message: "returned a response that could not be read. Try again later.",
  },
};

async function fetchProvider(
  fetch: typeof globalThis.fetch,
  url: string,
  provider = "Crossref",
): Promise<Response> {
  try {
    return await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": APP_USER_AGENT },
      // The configured provider is the only destination.
      redirect: "error",
      // One deadline for the request and the body read.
      signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
    });
  } catch (_error) {
    throw new ProviderFailure("unavailable", provider);
  }
}

async function readJson<T>(response: Response, provider = "Crossref"): Promise<T> {
  try {
    return await readProviderJson<T>(response);
  } catch (error) {
    const timedOut = error instanceof DOMException &&
      (error.name === "TimeoutError" || error.name === "AbortError");
    throw new ProviderFailure(timedOut ? "unavailable" : "invalid", provider);
  }
}

/** Inclusive publication-year bounds as a Crossref filter; null if unusable. */
function publicationFilter(fromYear: unknown, toYear: unknown): string | null {
  const bounds = [["from-pub-date", fromYear], ["until-pub-date", toYear]] as const;
  const clauses: string[] = [];
  for (const [name, year] of bounds) {
    if (year === undefined || year === null) continue;
    if (!Number.isInteger(year) || (year as number) < 1000 || (year as number) > 9999) return null;
    clauses.push(`${name}:${year}`);
  }
  if (clauses.length === 2 && (fromYear as number) > (toYear as number)) return null;
  return clauses.join(",");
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

/** Only markup publishers are known to deposit; "x<y" in a title is text. */
const TITLE_MARKUP =
  /<!--[\s\S]*?-->|<\/?(?:(?:mml|jats):[\w-]+|i|b|em|strong|sub|sup|sc|scp|ovl|u|tt|p|br|italic|bold|span|font|inf|math|m[ions]|mrow|mtext|msub|msup|mfrac)(?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*\s*\/?>/gi;

/** A title or container name as plain text: publishers deposit markup and entities. */
function cleanText(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return decodeEntitiesOnce(raw.replace(TITLE_MARKUP, "")).replace(/\s+/g, " ").trim();
}

function fullTitle(title: unknown, subtitle: unknown): string {
  const main = cleanText(title);
  const sub = cleanText(subtitle);
  if (!main || !sub || main.toLowerCase().includes(sub.toLowerCase())) return main;
  return /[:?!.]$/.test(main) ? `${main} ${sub}` : `${main}: ${sub}`;
}

/** "YYYY", "YYYY-MM" or "YYYY-MM-DD" from only the parts Crossref supplied. */
function dateText(parts: number[] | undefined): string | undefined {
  const [year, month, day] = parts ?? [];
  if (!Number.isInteger(year) || year < 1000 || year > 9999) return undefined;
  const text = String(year);
  if (!Number.isInteger(month) || month < 1 || month > 12) return text;
  const withMonth = `${text}-${String(month).padStart(2, "0")}`;
  if (!Number.isInteger(day) || day < 1 || day > 31) return withMonth;
  return `${withMonth}-${String(day).padStart(2, "0")}`;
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

function paperNotices(work: CrossrefWork | null | undefined): PaperNotice[] {
  const own = normalizeDoi(work?.DOI ?? "");
  const found = new Map<string, PaperNotice>();
  /** When each target was last reinstated; an undated reinstatement wins. */
  const reinstated = new Map<PaperNotice["about"], string>();
  const read = (updates: CrossrefUpdate[] | undefined, listsTargets: boolean) => {
    for (const update of Array.isArray(updates) ? updates : []) {
      const kind = (update.type ?? "").toLowerCase().replace(/-/g, "_");
      const type = Object.hasOwn(NOTICE_TYPES, kind) ? NOTICE_TYPES[kind] : undefined;
      const doi = update.DOI ?? "";
      // Some publishers record a retraction on the work as an update to itself.
      const about = listsTargets && normalizeDoi(doi) !== own ? "other-work" : "this-work";
      const date = dateText(update.updated?.["date-parts"]?.[0]);
      if (kind === "reinstatement") {
        const when = date ?? "9999";
        if (when > (reinstated.get(about) ?? "")) reinstated.set(about, when);
      }
      if (!type) continue;
      found.set(`${type} ${about} ${normalizeDoi(doi)}`, { type, about, doi, ...(date && { date }) });
    }
  };
  read(work?.["updated-by"], false);
  read(work?.["update-to"], true);
  // Some deposits mark a retraction only in the title.
  const marked = /^(?:retracted|withdrawn)(?: article)?\s*:/i.test(cleanText(work?.title?.[0]));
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

const CJK_NAME = /^[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}ー・\s]+$/u;
const NAME_SUFFIX = /^(?:jr\.?|sr\.?|ii|iii|iv)$/i;
/** A given name with a word that would be taken for the start of the surname. */
const PARTICLE_IN_GIVEN =
  /(?:^|\s)(?:['’]?\p{Ll}|(?:Van|Von|De|Den|Der|Del|Della|Di|Da|Du|Dos|Das|La|Le|El|Al|Ibn|St\.?|Ó|Ua|Uí|N[ií]c?|Mac)(?:\s|$))/u;

/**
 * The app stores names as strings: "Family, Given" says where the surname
 * starts when "Given Family" would not, "Family, Jr., Given" carries a suffix
 * and "{Name}" marks an organization. A copy of `storedAuthorName` in the app;
 * fixtures/author-names.json holds both to the same answers.
 */
function authorName(author: CrossrefAuthor | undefined): string {
  const given = author?.given?.trim() ?? "";
  const family = author?.family?.trim() ?? "";
  const generation = author?.suffix?.trim() ?? "";
  const suffix = NAME_SUFFIX.test(generation) ? generation : "";
  const whole = family ? (given || suffix ? "" : family) : author?.name?.trim() || given;
  if (whole) return whole.includes(" ") ? `{${whole}}` : whole;
  const clear = !suffix && !CJK_NAME.test(family + given) && !NAME_SUFFIX.test(family) &&
    !PARTICLE_IN_GIVEN.test(given) && (!family.includes(" ") || /^['’]?\p{Ll}/u.test(family));
  return clear ? `${given} ${family}`.trim() : [family, suffix, given].filter(Boolean).join(", ");
}

/** Keys whose value is empty are left out, so an absent detail stays absent. */
function present<T extends Record<string, unknown>>(fields: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(fields).filter(([, value]) => Array.isArray(value) ? value.length > 0 : Boolean(value)),
  ) as Partial<T>;
}

function formatCrossrefWork(work: CrossrefWork | null | undefined) {
  return {
    doi: work?.DOI || "",
    title: fullTitle(work?.title?.[0], work?.subtitle?.[0]) || "Untitled",
    authors:
      work?.author?.map((author) =>
        authorName(author),
      ) || [],
    abstract: normalizeAbstract(work?.abstract),
    publicationDate:
      work?.published?.["date-parts"]?.[0]?.[0] || work?.issued?.["date-parts"]?.[0]?.[0] || null,
    publicationDateText:
      dateText(work?.published?.["date-parts"]?.[0]) ?? dateText(work?.issued?.["date-parts"]?.[0]),
    sourceUrl: work?.URL || (work?.DOI ? `https://doi.org/${work.DOI}` : ""),
    containerTitle: cleanText(work?.["container-title"]?.[0]),
    publisher: cleanText(work?.publisher),
    type: work?.type || "article",
    ...present({
      volume: cleanText(work?.volume),
      issue: cleanText(work?.issue ?? work?.["journal-issue"]?.issue),
      pages: cleanText(work?.page ?? work?.["article-number"]),
      notices: paperNotices(work),
    }),
  };
}

interface DataCiteWork {
  doi?: string;
  titles?: { title?: string; titleType?: string }[];
  creators?: {
    name?: string;
    givenName?: string;
    familyName?: string;
    nameType?: string;
  }[];
  descriptions?: { description?: string; descriptionType?: string }[];
  publicationYear?: number;
  publisher?: string | { name?: string };
  types?: { resourceTypeGeneral?: string };
  container?: { title?: string; volume?: string; issue?: string; firstPage?: string; lastPage?: string };
}

const DATACITE_TYPES: Record<string, string> = {
  journalarticle: "journal-article",
  conferencepaper: "proceedings-article",
  bookchapter: "book-chapter",
  book: "book",
  preprint: "preprint",
  dissertation: "dissertation",
  report: "report",
};

/** A DataCite record in the same shape as a Crossref one. */
async function fetchDataCiteWork(fetch: typeof globalThis.fetch, doi: string) {
  const response = await fetchProvider(
    fetch,
    `https://api.datacite.org/dois/${encodeURIComponent(doi)}`,
    "DataCite",
  );
  if (response.status === 404) return null;
  if (!response.ok) throw new ProviderFailure("unavailable", "DataCite");
  const body = await readJson<{ data?: { attributes?: DataCiteWork } }>(response, "DataCite");
  const work = body?.data?.attributes;
  const title = work?.titles?.find((item) => !item.titleType)?.title ?? work?.titles?.[0]?.title;
  if (!work || !title) throw new ProviderFailure("invalid", "DataCite");
  // A response without the work's own DOI cannot be verified.
  if (!work.doi || normalizeDoi(work.doi) !== doi) return null;
  const arxiv = doi.startsWith("10.48550/arxiv.");
  const year = work.publicationYear;
  const { firstPage, lastPage } = work.container ?? {};
  const publisher = typeof work.publisher === "string" ? work.publisher : work.publisher?.name;
  const general = (work.types?.resourceTypeGeneral ?? "").toLowerCase();
  return {
    ...formatCrossrefWork({
      DOI: work.doi,
      title: [title],
      subtitle: work.titles?.flatMap((item) => item.titleType === "Subtitle" && item.title ? [item.title] : []),
      published: year ? { "date-parts": [[year]] } : undefined,
      "container-title": [arxiv ? "arXiv" : work.container?.title ?? ""],
      publisher: arxiv ? "arXiv" : publisher,
      type: arxiv ? "preprint" : DATACITE_TYPES[general] ?? (general || "other"),
      volume: work.container?.volume,
      issue: work.container?.issue,
      page: firstPage && lastPage && firstPage !== lastPage ? `${firstPage}-${lastPage}` : firstPage,
    }),
    authors: (work.creators ?? []).map((creator) => {
      const { givenName: given, familyName: family, name, nameType } = creator;
      // A personal name without parts is already "Family, Given".
      if (!family && nameType !== "Organizational" && name?.includes(",")) return name;
      return authorName({ given, family, name });
    }),
    abstract: normalizeAbstract(
      work.descriptions?.find((item) => item.descriptionType === "Abstract")?.description,
    ),
    registry: "datacite",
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

    const { doi, query, rows, sort, order, offset = 0, fromYear, toYear } = await req.json();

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
      const notFound = () =>
        jsonResponse({ error: { code: "NOT_FOUND", message: "Paper not found" } }, 404, corsHeaders);
      const fromDataCite = async () => {
        const work = await fetchDataCiteWork(fetch, requestedDoi);
        return work ? jsonResponse({ data: work }, 200, corsHeaders) : notFound();
      };
      // arXiv DOIs are never registered with Crossref.
      if (requestedDoi.startsWith("10.48550/arxiv.")) return await fromDataCite();

      const crossrefUrl = `https://api.crossref.org/works/${encodeURIComponent(requestedDoi)}`;
      const response = await fetchProvider(fetch, crossrefUrl);

      if (response.status === 404) return await fromDataCite();
      if (!response.ok) throw new ProviderFailure("unavailable");

      const data = await readJson<{ message?: CrossrefWork }>(response);
      if (!data?.message || typeof data.message !== "object") throw new ProviderFailure("invalid");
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
      const pageSize = Number.isNaN(parsedRows) ? 10 : Math.min(Math.max(parsedRows, 1), 100);
      params.set("rows", pageSize.toString());

      if (!Number.isInteger(offset) || offset < 0 || offset > MAX_OFFSET) {
        return jsonResponse(
          { error: { code: "INVALID_REQUEST", message: "offset must be a whole number from 0 to 10000" } },
          400,
          corsHeaders,
        );
      }
      if (offset > 0) params.set("offset", String(offset));

      const filter = publicationFilter(fromYear, toYear);
      if (filter === null) {
        return jsonResponse(
          {
            error: {
              code: "INVALID_REQUEST",
              message: "Publication years must be four digits, with the start no later than the end",
            },
          },
          400,
          corsHeaders,
        );
      }
      if (filter) params.set("filter", filter);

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
      const response = await fetchProvider(fetch, crossrefUrl);
      if (!response.ok) throw new ProviderFailure("unavailable");

      const data = await readJson<{
        message?: { items?: CrossrefWork[]; "total-results"?: number };
      }>(response);
      // A body without a result list is not an empty result.
      if (!Array.isArray(data?.message?.items)) throw new ProviderFailure("invalid");
      const papers = data.message.items.map(formatCrossrefWork);
      // A short page or the provider's own total marks the end.
      const next = offset + papers.length;
      const total = data.message["total-results"] ?? Infinity;
      const nextOffset = papers.length >= pageSize && next < total && next <= MAX_OFFSET
        ? next
        : null;

      return jsonResponse({ data: papers, nextOffset }, 200, corsHeaders);
    }

    return jsonResponse(
      { error: { code: "INVALID_REQUEST", message: "Must provide doi or query" } },
      400,
      corsHeaders,
    );
  } catch (error) {
    if (error instanceof ProviderFailure) {
      const { status, code, message } = PROVIDER_FAILURES[error.kind];
      return jsonResponse(
        { error: { code, message: `${error.provider} ${message}` } },
        status,
        corsHeaders,
      );
    }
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
