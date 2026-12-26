/**
 * Typed client for the `api` edge gateway (`supabase/functions/api`).
 *
 * List reads for resources whose gateway `select` matches the client row
 * shape exactly (notes, papers, ideas, tasks — see `ENTITY_CONFIGS` in
 * `supabase/functions/api/routes/entities.ts`) are routed through the
 * gateway, which paginates (`limit` default 100, clamped to 1–200) and
 * validates payloads. Topics are deliberately excluded: the gateway topics
 * list omits the `topic_notes/papers/ideas(count)` aggregates the client
 * needs, so routing it would zero out topic counts.
 *
 * Resilience contract:
 * - Gateway transport/server failures (network error, 5xx,
 *   malformed rows, unconfigured gateway) fall back to the direct Supabase
 *   read silently (logged only).
 * - One deadline covers gateway and fallback; expiry ends the read, not a new attempt.
 * - Client errors (4xx — validation/auth) are surfaced, never masked by
 *   fallback, so bad requests stay visible.
 * - Demo mode skips the gateway entirely and reads direct (demoSupabase).
 *
 * Zustand remains the single UI-state owner; this module only fetches rows.
 */

import { isValidRow, withDeadline } from "./boundedRead";
import { libraryContinuationFilter, type LibraryContinuation } from "./libraryContinuation";
import { supabase } from "./supabase";
import type { Paper } from "../types/database";
import * as supabaseModule from "./supabase";
import { logger } from "../utils/logger";

/**
 * Reads the demo-mode flag defensively: some test doubles mock
 * `lib/supabase` with only `{ supabase }`, and a missing export must never
 * crash list reads — it just means "not demo mode".
 */
function readIsDemoMode(): boolean {
  try {
    return (
      (supabaseModule as { isDemoMode?: unknown }).isDemoMode === true
    );
  } catch {
    return false;
  }
}

export const GATEWAY_DEFAULT_LIMIT = 100;
export const GATEWAY_MAX_LIMIT = 200;

/** Resources whose gateway list select matches the client row shape. */
export const GATEWAY_LIST_RESOURCES = [
  "notes",
  "papers",
  "ideas",
  "tasks",
] as const;

export type GatewayListResource = (typeof GATEWAY_LIST_RESOURCES)[number];

export type LibraryResource = Exclude<GatewayListResource, "tasks">;

export function selectLibraryRows(
  table: LibraryResource,
  userId: string,
  page?: Pick<GatewayListOptions, "limit" | "offset"> & { after?: LibraryContinuation },
) {
  const query = supabase
    .from(table)
    .select("*")
    .eq("user_id", userId)
    .order("updated_at", { ascending: false, nullsFirst: false })
    .order("id", { ascending: true });
  if (!page) return query;
  if (page.after) return query.or(libraryContinuationFilter(page.after)).range(0, clampGatewayLimit(page.limit) - 1);
  const start = clampGatewayOffset(page.offset);
  return query.range(start, start + clampGatewayLimit(page.limit) - 1);
}

export function selectLibraryItem<T>(table: LibraryResource, userId: string, id: string) {
  return supabase.from(table).select("*").eq("user_id", userId).eq("id", id).maybeSingle<T>();
}

export class GatewayError extends Error {
  readonly status: number;
  readonly code: string;
  /** Milliseconds the server asked callers to wait (Retry-After), when sent. */
  readonly retryAfterMs: number | null;

  constructor(
    message: string,
    opts: { status: number; code: string; retryAfterMs?: number | null },
  ) {
    super(message);
    this.name = "GatewayError";
    this.status = opts.status;
    this.code = opts.code;
    this.retryAfterMs = opts.retryAfterMs ?? null;
  }
}

export function getGatewayBaseUrl(): string | null {
  const raw = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  if (!raw) return null;
  return `${raw.replace(/\/$/, "")}/functions/v1/api/v1`;
}

/** Mirror of the server clamp (`entities.ts` handleList): 1–200, default 100. */
export function clampGatewayLimit(limit: number | undefined): number {
  if (!Number.isFinite(limit as number)) return GATEWAY_DEFAULT_LIMIT;
  return Math.min(
    Math.max(Math.trunc(limit as number), 1),
    GATEWAY_MAX_LIMIT,
  );
}

export function clampGatewayOffset(offset: number | undefined): number {
  if (!Number.isFinite(offset as number)) return 0;
  return Math.max(Math.trunc(offset as number), 0);
}

interface GatewayErrorBody {
  error?: { code?: string; message?: string };
}

function extractGatewayError(body: unknown, status: number): {
  code: string;
  message: string;
} {
  if (
    typeof body === "object" &&
    body !== null &&
    "error" in body &&
    typeof (body as GatewayErrorBody).error === "object" &&
    (body as GatewayErrorBody).error !== null
  ) {
    const nested = (body as GatewayErrorBody).error as {
      code?: unknown;
      message?: unknown;
    };
    return {
      code:
        typeof nested.code === "string" && nested.code
          ? nested.code
          : "GATEWAY_ERROR",
      message:
        typeof nested.message === "string" && nested.message
          ? nested.message
          : `Gateway request failed (${status})`,
    };
  }
  return { code: "GATEWAY_ERROR", message: `Gateway request failed (${status})` };
}

function extractDataArray<T>(resource: GatewayListResource, body: unknown): T[] {
  if (
    typeof body === "object" &&
    body !== null &&
    "data" in body &&
    Array.isArray((body as { data: unknown }).data) &&
    (body as { data: unknown[] }).data.every((row) => isValidRow(resource, row))
  ) {
    return (body as { data: T[] }).data;
  }
  throw new GatewayError("Gateway returned an unexpected response shape", {
    status: 502,
    code: "GATEWAY_BAD_RESPONSE",
  });
}

export interface GatewayListOptions {
  limit?: number;
  offset?: number;
  /** Injectable for tests; defaults to the configured edge function URL. */
  baseUrl?: string | null;
  fetchFn?: typeof fetch;
  /** Injectable auth token; resolved via getSession when omitted. */
  accessToken?: string | null;
}

/**
 * GET `/{resource}?limit=&offset=` through the edge gateway.
 * Throws GatewayError on any non-2xx (callers decide fallback vs surface).
 */
function parseRetryAfterMs(response: Response): number | null {
  const header = response.headers?.get?.("Retry-After");
  const seconds = header ? Number(header) : NaN;
  return Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : null;
}

export function listViaGateway<T>(
  resource: GatewayListResource,
  opts: GatewayListOptions = {},
): Promise<{ data: T[] }> {
  return withDeadline((signal) => readGateway<T>(resource, opts, signal));
}

async function readGateway<T>(
  resource: GatewayListResource,
  opts: GatewayListOptions,
  signal: AbortSignal,
): Promise<{ data: T[] }> {
  signal.throwIfAborted();
  const baseUrl = opts.baseUrl === undefined ? getGatewayBaseUrl() : opts.baseUrl;
  if (!baseUrl) {
    throw new GatewayError("API gateway is not configured", {
      status: 0,
      code: "GATEWAY_UNAVAILABLE",
    });
  }

  const limit = clampGatewayLimit(opts.limit);
  const offset = clampGatewayOffset(opts.offset);

  const url = `${baseUrl}/${resource}?limit=${limit}&offset=${offset}`;
  let accessToken = opts.accessToken;
  if (accessToken === undefined) {
    try {
      const { data } = await supabase.auth.getSession();
      accessToken = data.session?.access_token ?? null;
    } catch {
      accessToken = null;
    }
  }

  // A stalled session lookup can resolve after expiry; do not start a late fetch.
  signal.throwIfAborted();
  let response: Response;
  try {
    response = await (opts.fetchFn ?? fetch)(url, {
      signal,
      headers: {
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        "Content-Type": "application/json",
      },
    });
  } catch (error) {
    throw new GatewayError(
      error instanceof Error ? error.message : "Gateway request failed",
      { status: 0, code: "GATEWAY_UNAVAILABLE" },
    );
  }

  signal.throwIfAborted();
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }

  signal.throwIfAborted();
  if (!response.ok) {
    const { code, message } = extractGatewayError(body, response.status);
    throw new GatewayError(message, {
      status: response.status,
      code,
      retryAfterMs: parseRetryAfterMs(response),
    });
  }

  return { data: extractDataArray<T>(resource, body) };
}

export type ListSource = "gateway" | "direct";

/**
 * List through the gateway with automatic silent fallback to `direct` on
 * transport/server failure. 4xx GatewayErrors (validation/auth) are
 * re-thrown so validation errors surface instead of being masked.
 */
export function listWithGatewayFallback<T>(
  resource: GatewayListResource,
  opts: GatewayListOptions,
  direct: (signal: AbortSignal) => Promise<T[]>,
  /** Optional signal from a caller's enclosing read deadline (e.g. rate-limit retries). */
  deadlineSignal?: AbortSignal,
): Promise<{ data: T[]; source: ListSource }> {
  const run = async (signal: AbortSignal): Promise<{ data: T[]; source: ListSource }> => {
    signal.throwIfAborted();
    if (readIsDemoMode()) {
      const data = await direct(signal);
      signal.throwIfAborted();
      return { data, source: "direct" };
    }
    try {
      const { data } = await readGateway<T>(resource, opts, signal);
      return { data, source: "gateway" };
    } catch (error) {
      // Expiry is the end of the logical read, even if the gateway ignores abort.
      signal.throwIfAborted();
      if (
        error instanceof GatewayError &&
        error.status >= 400 &&
        error.status < 500
      ) {
        throw error;
      }
      logger.warn(
        `API gateway list failed for ${resource}; falling back to direct read`,
        error,
      );
      const rows = await direct(signal);
      signal.throwIfAborted();
      logger.warn(`API gateway list for ${resource} recovered by direct read`);
      return { data: rows, source: "direct" };
    }
  };
  return deadlineSignal ? run(deadlineSignal) : withDeadline(run);
}

/** Look beyond the loaded library window for an exact, normalized saved DOI. */
export async function findSavedPaperByDoi(
  userId: string,
  doi: string,
): Promise<Paper | null> {
  try {
    // Escape DOI punctuation before anchoring; this is exact, not a wildcard search.
    const literal = doi.replace(/[.*+?^{}()|[\]\\$]/g, "\\$&");
    const { data, error } = await supabase
      .from("papers")
      .select("*")
      .eq("user_id", userId)
      .regexIMatch("doi", "^" + literal + "$")
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    return error ? null : data;
  } catch {
    return null;
  }
}

const GLOBAL_SEARCH_RPC = "global_search";

export interface GlobalSearchRow {
  entity_type: "note" | "paper" | "idea" | "task" | "topic";
  entity_id: string;
  title: string | null;
  snippet: string | null;
  rank: number;
  updated_at: string;
  /** Which field matched; absent on servers that predate the label. */
  matched_field?: "title" | "tag" | "author" | "body";
}

/** Optional narrowing for workspace search; omitted keys keep the global default. */
export interface GlobalSearchScope {
  entityTypes?: GlobalSearchRow["entity_type"][];
  taskState?: "open" | "completed";
  topicId?: string;
  publishedFrom?: number;
  publishedTo?: number;
  sort?: "recent";
}

/** The most matches the palette can reveal; one extra row is asked for to detect more. */
export const SEARCH_RESULT_LIMIT = 100;

/** Returns the row when it can be opened safely, or nothing for a malformed hit. */
function parseSearchRow(value: unknown): GlobalSearchRow[] {
  const row = (value ?? {}) as Partial<Record<keyof GlobalSearchRow, unknown>>;
  const textOrNull = (field: unknown) => field == null || typeof field === "string";
  if (
    !["note", "paper", "idea", "task", "topic"].includes(row.entity_type as string) ||
    // The id becomes a path segment.
    typeof row.entity_id !== "string" || !/^[\w-]+$/.test(row.entity_id) ||
    !textOrNull(row.title) || !textOrNull(row.snippet)
  ) {
    return [];
  }
  return [value as GlobalSearchRow];
}

/** Null means the RPC is unavailable and the caller can show local matches. */
export async function serverSearch(
  userId: string,
  query: string,
  scope: GlobalSearchScope = {},
): Promise<GlobalSearchRow[] | null> {
  try {
    const result = await supabase.rpc(GLOBAL_SEARCH_RPC, {
      search_user_id: userId,
      search_query: query,
      limit_count: SEARCH_RESULT_LIMIT + 1,
      p_entity_types: scope.entityTypes,
      p_task_state: scope.taskState,
      p_topic_id: scope.topicId,
      p_published_from: scope.publishedFrom,
      p_published_to: scope.publishedTo,
      p_sort: scope.sort,
    });
    return result?.error || !Array.isArray(result?.data)
      ? null
      : result.data.flatMap(parseSearchRow);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Gateway surface contract — consumed by the parity harness
// (src/test/lib/parity-*.test.ts).
// ---------------------------------------------------------------------------

export const GATEWAY_SURFACE = {
  lists: [...GATEWAY_LIST_RESOURCES],
  rpc: [
    {
      name: GLOBAL_SEARCH_RPC,
      args: [
        "search_user_id",
        "search_query",
        "limit_count",
        "p_entity_types",
        "p_task_state",
        "p_topic_id",
        "p_published_from",
        "p_published_to",
        "p_sort",
      ],
    },
    {
      name: "save_idea_with_links",
      args: [
        "p_idea_id",
        "p_user_id",
        "p_title",
        "p_description",
        "p_stage",
        "p_linked_note_ids",
        "p_linked_paper_ids",
        "p_stage_reason",
        "p_details",
      ],
    },
  ],
  functions: ["fetch-paper", "deep-research"],
} as const;
