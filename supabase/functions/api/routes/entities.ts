import { validTaskSubtasks } from "../_shared/taskSubtasks.ts";
import {
  type AuthContext,
  requireScopes,
  writeAudit,
} from "../_shared/auth.ts";
import { errorResponse, jsonResponse } from "../_shared/http.ts";
import {
  afterCursorFilter,
  CURSOR_START,
  type CursorPosition,
  decodeCursor,
  encodeCursor,
} from "../_shared/cursor.ts";
import {
  createOnce,
  findKeyedOutcome,
  hashRequest,
  type KeyedOutcome,
  type KeyedRequest,
  readIdempotencyKey,
} from "../_shared/idempotency.ts";
import {
  internalError,
  logSideEffectFailure,
} from "../_shared/requestReference.ts";
import {
  requiredRevision,
  revisionHeaders,
  staleRevisionResponse,
} from "../_shared/revision.ts";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_BATCH_ITEMS = 50;

export type EntityResource =
  | "notes"
  | "papers"
  | "ideas"
  | "topics"
  | "tasks"
  | "goals";
type EntityAction =
  | "list"
  | "get"
  | "create"
  | "update"
  | "delete"
  | "batchCreate"
  | "attach"
  | "detach";
type TopicEntityType = "note" | "paper" | "idea";

export interface EntityRouteMatch {
  action: EntityAction;
  resource: EntityResource;
  id?: string;
}

interface EntityConfig {
  resource: EntityResource;
  table: string;
  scopeResource: string;
  /**
   * What the API returns. Queries read whole rows and publish these, so a
   * column whose migration is not applied yet is left out instead of failing
   * the request.
   */
  columns: string[];
  orderColumn: string;
}

interface ValidationOk {
  ok: true;
  payload: Record<string, unknown>;
}

interface ValidationErr {
  ok: false;
  error: string;
}

type ValidationResult = ValidationOk | ValidationErr;

const ENTITY_CONFIGS: Record<EntityResource, EntityConfig> = {
  notes: {
    resource: "notes",
    table: "notes",
    scopeResource: "notes",
    columns: [
      "id", "user_id", "title", "markdown_body", "tags", "linked_entity_ids",
      "archived_at", "created_at", "updated_at",
    ],
    orderColumn: "updated_at",
  },
  papers: {
    resource: "papers",
    table: "papers",
    scopeResource: "papers",
    columns: [
      "id", "user_id", "title", "authors", "doi", "source_url", "status",
      "topic_ids", "abstract", "publication_date", "venue", "publisher",
      "work_type", "volume", "issue", "pages", "citation_key",
      "reading_position", "captured_from", "access_links", "created_at",
      "updated_at",
    ],
    orderColumn: "updated_at",
  },
  ideas: {
    resource: "ideas",
    table: "ideas",
    scopeResource: "ideas",
    columns: [
      "id", "user_id", "title", "description", "stage", "linked_note_ids",
      "linked_paper_ids", "success_criteria", "falsification_criteria",
      "evidence_annotations", "stage_history", "next_review_date",
      "archived_at", "priority_impact", "priority_effort",
      "priority_confidence", "pin_order", "created_at", "updated_at",
    ],
    orderColumn: "updated_at",
  },
  topics: {
    resource: "topics",
    table: "topics",
    scopeResource: "topics",
    columns: [
      "id", "user_id", "name", "description", "kind", "created_at",
      "updated_at",
    ],
    orderColumn: "updated_at",
  },
  tasks: {
    resource: "tasks",
    table: "tasks",
    scopeResource: "tasks",
    columns: [
      "id", "user_id", "title", "description", "completed", "subtasks",
      "priority", "category", "project_id", "source_idea_id", "due_date",
      "created_at", "updated_at",
    ],
    orderColumn: "due_date",
  },
  goals: {
    resource: "goals",
    table: "research_goals",
    scopeResource: "goals",
    columns: [
      "id", "user_id", "title", "description", "target_date", "progress",
      "progress_source", "target_value", "status", "created_at", "updated_at",
    ],
    orderColumn: "updated_at",
  },
};

const TOPIC_LINKS: Record<
  TopicEntityType,
  { table: string; column: string; entityTable: string }
> = {
  note: { table: "topic_notes", column: "note_id", entityTable: "notes" },
  paper: { table: "topic_papers", column: "paper_id", entityTable: "papers" },
  idea: { table: "topic_ideas", column: "idea_id", entityTable: "ideas" },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function rowOrNull(value: unknown): Record<string, unknown> | null {
  return value ? (value as Record<string, unknown>) : null;
}

/** The published part of a stored row. */
function publicRow(
  resource: EntityResource,
  row: object,
): Record<string, unknown> {
  const { columns } = configFor(resource);
  return Object.fromEntries(
    Object.entries(row).filter(([column]) => columns.includes(column)),
  );
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) &&
    value.every((item) => typeof item === "string");
}

function trimString(value: unknown): string | undefined {
  return typeof value === "string" ? value.trim() : undefined;
}

function optionalTrimmedString(
  payload: Record<string, unknown>,
  source: Record<string, unknown>,
  field: string,
  maxLength?: number,
): string | null {
  const raw = source[field];
  if (raw === null) {
    payload[field] = null;
    return null;
  }
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (maxLength && trimmed.length > maxLength) {
    throw new Error(`${field} exceeds ${maxLength} characters`);
  }
  payload[field] = trimmed || null;
  return trimmed || null;
}

function copyStringArray(
  payload: Record<string, unknown>,
  source: Record<string, unknown>,
  field: string,
): void {
  if (source[field] === undefined) return;
  if (!isStringArray(source[field])) {
    throw new Error(`${field} must be an array of strings`);
  }
  payload[field] = source[field];
}

function copyBoolean(
  payload: Record<string, unknown>,
  source: Record<string, unknown>,
  field: string,
): void {
  if (source[field] === undefined) return;
  if (typeof source[field] !== "boolean") {
    throw new Error(`${field} must be a boolean`);
  }
  payload[field] = source[field];
}

function copyInteger(
  payload: Record<string, unknown>,
  source: Record<string, unknown>,
  field: string,
  min?: number,
): void {
  if (source[field] === undefined) return;
  if (!Number.isInteger(source[field])) {
    throw new Error(`${field} must be an integer`);
  }
  if (min !== undefined && (source[field] as number) < min) {
    throw new Error(`${field} must be at least ${min}`);
  }
  payload[field] = source[field];
}

function copyUuid(
  payload: Record<string, unknown>,
  source: Record<string, unknown>,
  field: string,
): void {
  if (
    source[field] === undefined || source[field] === null ||
    source[field] === ""
  ) return;
  if (
    typeof source[field] !== "string" || !UUID_RE.test(source[field] as string)
  ) {
    throw new Error(`${field} must be a UUID`);
  }
  payload[field] = source[field];
}

function copyDateLike(
  payload: Record<string, unknown>,
  source: Record<string, unknown>,
  field: string,
): void {
  if (source[field] === undefined) return;
  if (source[field] === null || source[field] === "") {
    payload[field] = null;
    return;
  }
  if (typeof source[field] !== "string") {
    throw new Error(`${field} must be a string`);
  }
  const trimmed = source[field].trim();
  if (Number.isNaN(Date.parse(trimmed))) {
    throw new Error(`${field} must be a valid date`);
  }
  payload[field] = trimmed;
}

function copyEnum(
  payload: Record<string, unknown>,
  source: Record<string, unknown>,
  field: string,
  allowed: readonly string[],
  fallback?: string,
): void {
  const value = source[field] === undefined || source[field] === null ||
      source[field] === ""
    ? fallback
    : source[field];
  if (value === undefined) return;
  if (typeof value !== "string" || !allowed.includes(value)) {
    throw new Error(`${field} must be one of: ${allowed.join(", ")}`);
  }
  payload[field] = value;
}

function isValidUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function parseResource(value: string): EntityResource | null {
  if (value === "research_goals" || value === "goals") return "goals";
  if (
    value === "notes" ||
    value === "papers" ||
    value === "ideas" ||
    value === "topics" ||
    value === "tasks"
  ) {
    return value;
  }
  return null;
}

export function isValidUuid(value: string): boolean {
  return UUID_RE.test(value);
}

export function matchEntityRoute(
  method: string,
  path: string,
): EntityRouteMatch | null {
  const batchMatch = /^\/([^/]+):batchCreate$/.exec(path);
  if (method === "POST" && batchMatch) {
    const resource = parseResource(batchMatch[1]);
    return resource ? { action: "batchCreate", resource } : null;
  }

  const topicLinkMatch = /^\/topics\/([^/]+)\/(attach|detach)$/.exec(path);
  if (method === "POST" && topicLinkMatch) {
    return {
      action: topicLinkMatch[2] as "attach" | "detach",
      resource: "topics",
      id: topicLinkMatch[1],
    };
  }

  const collectionMatch = /^\/([^/]+)$/.exec(path);
  if (collectionMatch) {
    const resource = parseResource(collectionMatch[1]);
    if (!resource) return null;
    if (method === "GET") return { action: "list", resource };
    if (method === "POST") return { action: "create", resource };
  }

  const itemMatch = /^\/([^/]+)\/([^/]+)$/.exec(path);
  if (itemMatch) {
    const resource = parseResource(itemMatch[1]);
    if (!resource) return null;
    if (method === "GET") return { action: "get", resource, id: itemMatch[2] };
    if (method === "PATCH") {
      return { action: "update", resource, id: itemMatch[2] };
    }
    if (method === "DELETE") {
      return { action: "delete", resource, id: itemMatch[2] };
    }
  }

  return null;
}

export function requiredScopeForRoute(route: EntityRouteMatch): string {
  const scopeResource = ENTITY_CONFIGS[route.resource].scopeResource;
  const mode = route.action === "list" || route.action === "get"
    ? "read"
    : "write";
  return `${scopeResource}:${mode}`;
}

export function validateBatchItems(
  value: unknown,
): { ok: true; items: unknown[] } | ValidationErr {
  const items = Array.isArray(value)
    ? value
    : isRecord(value) && Array.isArray(value.items)
    ? value.items
    : isRecord(value) && Array.isArray(value.data)
    ? value.data
    : null;
  if (!items) {
    return {
      ok: false,
      error: "Batch body must be an array or contain items/data array",
    };
  }
  if (items.length > MAX_BATCH_ITEMS) {
    return {
      ok: false,
      error: `Batch create accepts at most ${MAX_BATCH_ITEMS} items`,
    };
  }
  return { ok: true, items };
}

export function validateEntityPayload(
  resource: EntityResource,
  value: unknown,
  operation: "create" | "update",
  userId = "00000000-0000-4000-8000-000000000000",
): ValidationResult {
  if (!isRecord(value)) {
    return { ok: false, error: "Request body must be a JSON object" };
  }

  const payload: Record<string, unknown> = {};
  if (operation === "create") payload.user_id = userId;

  try {
    switch (resource) {
      case "notes": {
        if (operation === "create") {
          const body = trimString(value.markdown_body);
          if (!body) return { ok: false, error: "markdown_body is required" };
          if (body.length > 100000) {
            return {
              ok: false,
              error: "markdown_body exceeds 100000 characters",
            };
          }
          payload.markdown_body = body;
          payload.tags = isStringArray(value.tags) ? value.tags : [];
        } else if (value.markdown_body !== undefined) {
          const body = trimString(value.markdown_body);
          if (!body) {
            return { ok: false, error: "markdown_body cannot be empty" };
          }
          if (body.length > 100000) {
            return {
              ok: false,
              error: "markdown_body exceeds 100000 characters",
            };
          }
          payload.markdown_body = body;
        }
        optionalTrimmedString(payload, value, "title", 255);
        copyStringArray(payload, value, "tags");
        copyStringArray(payload, value, "linked_entity_ids");
        break;
      }

      case "papers": {
        if (operation === "create") {
          const title = trimString(value.title);
          if (!title) return { ok: false, error: "title is required" };
          if (title.length > 255) {
            return { ok: false, error: "title exceeds 255 characters" };
          }
          payload.title = title;
          payload.authors = isStringArray(value.authors) ? value.authors : [];
        } else if (value.title !== undefined) {
          const title = trimString(value.title);
          if (!title) return { ok: false, error: "title cannot be empty" };
          if (title.length > 255) {
            return { ok: false, error: "title exceeds 255 characters" };
          }
          payload.title = title;
        }
        copyStringArray(payload, value, "authors");
        optionalTrimmedString(payload, value, "doi", 255);
        if (value.source_url !== undefined) {
          const url = optionalTrimmedString(payload, value, "source_url", 2048);
          if (url && !isValidUrl(url)) {
            return { ok: false, error: "source_url must be an http(s) URL" };
          }
        }
        copyEnum(
          payload,
          value,
          "status",
          ["To Read", "Reading", "Read"],
          operation === "create" ? "To Read" : undefined,
        );
        copyStringArray(payload, value, "topic_ids");
        optionalTrimmedString(payload, value, "abstract", 5000);
        if (value.publication_date !== undefined) {
          const raw = trimString(value.publication_date);
          payload.publication_date = raw || null;
        }
        break;
      }

      case "ideas": {
        if (operation === "create") {
          const title = trimString(value.title);
          if (!title) return { ok: false, error: "title is required" };
          if (title.length > 255) {
            return { ok: false, error: "title exceeds 255 characters" };
          }
          payload.title = title;
        } else if (value.title !== undefined) {
          const title = trimString(value.title);
          if (!title) return { ok: false, error: "title cannot be empty" };
          if (title.length > 255) {
            return { ok: false, error: "title exceeds 255 characters" };
          }
          payload.title = title;
        }
        optionalTrimmedString(payload, value, "description", 5000);
        copyEnum(
          payload,
          value,
          "stage",
          ["Seed", "Developing", "Supported", "Mature"],
          operation === "create" ? "Seed" : undefined,
        );
        copyStringArray(payload, value, "linked_note_ids");
        copyStringArray(payload, value, "linked_paper_ids");
        break;
      }

      case "topics": {
        if (operation === "create") {
          const name = trimString(value.name);
          if (!name) return { ok: false, error: "name is required" };
          if (name.length > 50) {
            return { ok: false, error: "name exceeds 50 characters" };
          }
          payload.name = name;
        } else if (value.name !== undefined) {
          const name = trimString(value.name);
          if (!name) return { ok: false, error: "name cannot be empty" };
          if (name.length > 50) {
            return { ok: false, error: "name exceeds 50 characters" };
          }
          payload.name = name;
        }
        optionalTrimmedString(payload, value, "description", 500);
        break;
      }

      case "tasks": {
        if (operation === "create") {
          const title = trimString(value.title);
          if (!title) return { ok: false, error: "title is required" };
          if (title.length > 255) {
            return { ok: false, error: "title exceeds 255 characters" };
          }
          payload.title = title;
          payload.completed = typeof value.completed === "boolean"
            ? value.completed
            : false;
        } else if (value.title !== undefined) {
          const title = trimString(value.title);
          if (!title) return { ok: false, error: "title cannot be empty" };
          if (title.length > 255) {
            return { ok: false, error: "title exceeds 255 characters" };
          }
          payload.title = title;
        }
        optionalTrimmedString(payload, value, "description", 1000);
        copyBoolean(payload, value, "completed");
        if (value.subtasks !== undefined) {
          if (!validTaskSubtasks(value.subtasks)) {
            return { ok: false, error: "subtasks must contain up to 50 unique items with titles of 1–200 characters" };
          }
          payload.subtasks = value.subtasks;
        }
        copyEnum(
          payload,
          value,
          "priority",
          ["high", "medium", "low"],
          operation === "create" ? "medium" : undefined,
        );
        optionalTrimmedString(payload, value, "category", 255);
        copyUuid(payload, value, "project_id");
        copyDateLike(payload, value, "due_date");
        break;
      }

      case "goals": {
        if (operation === "create") {
          const title = trimString(value.title);
          if (!title) return { ok: false, error: "title is required" };
          if (title.length > 255) {
            return { ok: false, error: "title exceeds 255 characters" };
          }
          payload.title = title;
        } else if (value.title !== undefined) {
          const title = trimString(value.title);
          if (!title) return { ok: false, error: "title cannot be empty" };
          if (title.length > 255) {
            return { ok: false, error: "title exceeds 255 characters" };
          }
          payload.title = title;
        }
        optionalTrimmedString(payload, value, "description", 5000);
        copyDateLike(payload, value, "target_date");
        copyInteger(payload, value, "progress", 0);
        copyInteger(payload, value, "target_value", 1);
        copyEnum(
          payload,
          value,
          "status",
          ["active", "completed", "archived"],
          operation === "create" ? "active" : undefined,
        );
        break;
      }
    }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Invalid request body",
    };
  }

  if (operation === "update" && Object.keys(payload).length === 0) {
    return { ok: false, error: "At least one updatable field is required" };
  }

  return { ok: true, payload };
}

async function parseJsonBody(
  req: Request,
  corsHeaders: Record<string, string>,
): Promise<unknown | Response> {
  try {
    return await req.json();
  } catch {
    return errorResponse(
      "VALIDATION_ERROR",
      "Invalid JSON body",
      400,
      corsHeaders,
    );
  }
}

function invalidIdResponse(corsHeaders: Record<string, string>): Response {
  return errorResponse("VALIDATION_ERROR", "Invalid id", 400, corsHeaders);
}

function postgrestMessage(error: unknown): string {
  if (isRecord(error) && typeof error.message === "string") {
    return error.message;
  }
  return "Database operation failed";
}

function configFor(resource: EntityResource): EntityConfig {
  return ENTITY_CONFIGS[resource];
}

/** One page of a cursor traversal; see _shared/cursor.ts for the ordering. */
async function listByCursor(
  ctx: AuthContext,
  route: EntityRouteMatch,
  corsHeaders: Record<string, string>,
  cursor: string,
  limit: number,
): Promise<Response> {
  const position = cursor === CURSOR_START
    ? null
    : decodeCursor(route.resource, cursor);
  if (cursor !== CURSOR_START && !position) {
    return errorResponse(
      "VALIDATION_ERROR",
      `cursor must be "${CURSOR_START}" or a next_cursor from this collection`,
      400,
      corsHeaders,
    );
  }

  const config = configFor(route.resource);
  let query = ctx.supabaseAdmin
    .from(config.table)
    .select("*")
    .eq("user_id", ctx.userId);
  if (position) query = query.or(afterCursorFilter(position));
  // One extra row shows whether another page exists.
  const { data, error } = await query
    .order("created_at", { ascending: false, nullsFirst: false })
    .order("id", { ascending: true })
    .limit(limit + 1);
  if (error) {
    return internalError(
      `list ${config.table} by cursor`,
      error,
      `Failed to list ${route.resource}`,
      corsHeaders,
    );
  }

  const rows = (data ?? []) as unknown as CursorPosition[];
  const page = rows.slice(0, limit);
  return jsonResponse(
    {
      data: page.map((row) => publicRow(route.resource, row)),
      next_cursor: rows.length > limit
        ? encodeCursor(route.resource, page[page.length - 1])
        : null,
    },
    200,
    corsHeaders,
  );
}

async function handleList(
  ctx: AuthContext,
  req: Request,
  route: EntityRouteMatch,
  corsHeaders: Record<string, string>,
): Promise<Response> {
  const config = configFor(route.resource);
  const url = new URL(req.url);
  const requestedLimit = Number(url.searchParams.get("limit") ?? "100");
  const limit = Number.isFinite(requestedLimit)
    ? Math.min(Math.max(Math.trunc(requestedLimit), 1), 200)
    : 100;
  const cursor = url.searchParams.get("cursor");
  if (cursor !== null) {
    if (url.searchParams.has("offset")) {
      return errorResponse(
        "VALIDATION_ERROR",
        "Use either cursor or offset, not both",
        400,
        corsHeaders,
      );
    }
    return await listByCursor(
      ctx,
      route,
      corsHeaders,
      cursor,
      limit,
    );
  }
  const requestedOffset = Number(url.searchParams.get("offset") ?? "0");
  const offset = Number.isFinite(requestedOffset)
    ? Math.max(Math.trunc(requestedOffset), 0)
    : 0;

  const { data, error } = await ctx.supabaseAdmin
    .from(config.table)
    .select("*")
    .eq("user_id", ctx.userId)
    .order(config.orderColumn, { ascending: false, nullsFirst: false })
    // Rows that share a value keep one order, so pages do not repeat or miss any.
    .order("id", { ascending: true })
    .range(offset, offset + limit - 1);

  if (error) {
    return internalError(
      `list ${config.table}`,
      error,
      `Failed to list ${route.resource}`,
      corsHeaders,
    );
  }

  return jsonResponse(
    { data: (data ?? []).map((row) => publicRow(route.resource, row)) },
    200,
    corsHeaders,
  );
}

async function handleGet(
  ctx: AuthContext,
  route: EntityRouteMatch,
  corsHeaders: Record<string, string>,
): Promise<Response> {
  if (!route.id || !isValidUuid(route.id)) {
    return invalidIdResponse(corsHeaders);
  }
  const config = configFor(route.resource);

  const { data, error } = await ctx.supabaseAdmin
    .from(config.table)
    .select("*")
    .eq("id", route.id)
    .eq("user_id", ctx.userId)
    .maybeSingle();

  if (error) {
    return internalError(
      `get ${config.table}`,
      error,
      `Failed to get ${route.resource}`,
      corsHeaders,
    );
  }
  if (!data) {
    return errorResponse(
      "NOT_FOUND",
      `${route.resource} not found`,
      404,
      corsHeaders,
    );
  }

  const row = publicRow(route.resource, data);
  return jsonResponse({ data: row }, 200, {
    ...corsHeaders,
    ...revisionHeaders(row),
  });
}

async function selectOwnedRow(
  ctx: AuthContext,
  table: string,
  id: string,
  select = "id",
): Promise<{ data: Record<string, unknown> | null; error: unknown }> {
  const { data, error } = await ctx.supabaseAdmin
    .from(table)
    .select(select)
    .eq("id", id)
    .eq("user_id", ctx.userId)
    .maybeSingle();
  return { data: rowOrNull(data), error };
}

async function saveIdeaWithLinks(
  ctx: AuthContext,
  payload: Record<string, unknown>,
  ideaId: string | null,
  revision: string | null = null,
): Promise<{ data: unknown | null; error: unknown | null }> {
  if (ctx.authMode !== "jwt") {
    return { data: null, error: new Error("RPC requires JWT auth") };
  }

  const { data, error } = await ctx.supabaseUser.rpc(
    revision ? "save_idea_with_links_if_current" : "save_idea_with_links",
    {
      ...(revision ? { p_expected_updated_at: revision } : {}),
      p_user_id: ctx.userId,
      p_idea_id: ideaId,
      p_title: payload.title,
      p_description: payload.description ?? null,
      p_stage: payload.stage ?? "Seed",
      // Null keeps an existing idea's stored links.
      p_linked_note_ids: payload.linked_note_ids ?? (ideaId ? null : []),
      p_linked_paper_ids: payload.linked_paper_ids ?? (ideaId ? null : []),
    },
  );

  return { data: data ?? null, error: error ?? null };
}

/**
 * PR20-84: re-validate idea link ids before the direct-insert/update fallback.
 * The JWT-bound `save_idea_with_links` RPC runs as the caller (auth.uid()
 * enforced) and owns the idea row; the service-role fallback below only sees
 * string arrays, so at minimum the ids must be UUID-shaped, and P1 Batch 3
 * adds the per-row ownership proof in verifyIdeaLinkOwnership. Returns an
 * error message, if invalid.
 */
function validateIdeaLinkFallback(
  payload: Record<string, unknown>,
): string | null {
  for (const field of ["linked_note_ids", "linked_paper_ids"] as const) {
    const value = payload[field];
    if (value === undefined) continue;
    if (!isStringArray(value)) {
      return `${field} must be an array of strings`;
    }
    if (!value.every((id) => UUID_RE.test(id))) {
      return `${field} must be an array of UUIDs`;
    }
  }
  return null;
}

/**
 * P1 Batch 3: verify idea link ownership for the API-key (service-role)
 * fallback path. The JWT-bound `save_idea_with_links` RPC runs as the caller
 * (auth.uid() enforced) and the attach/detach handler checks ownership via
 * selectOwnedRow for both auth modes — but the fallback direct insert/update
 * below only shape-validated the ids, so an API-key caller could link (and
 * thereby leak the existence of) another user's notes/papers. Every linked id
 * must exist in a row owned by ctx.userId; legit owned links pass unchanged.
 */
export async function verifyIdeaLinkOwnership(
  ctx: AuthContext,
  payload: Record<string, unknown>,
): Promise<string | null> {
  const checks = [
    { field: "linked_note_ids", table: "notes" },
    { field: "linked_paper_ids", table: "papers" },
  ] as const;
  for (const { field, table } of checks) {
    const value = payload[field];
    if (value === undefined) continue;
    // Shape errors are reported by validateIdeaLinkFallback; skip here so the
    // caller keeps the precise message.
    if (!isStringArray(value)) continue;
    if (value.length === 0) continue;
    const { data, error } = await ctx.supabaseAdmin
      .from(table)
      .select("id")
      .in("id", value)
      .eq("user_id", ctx.userId);
    if (error) return `could not verify ${field} ownership`;
    const owned = new Set(
      ((data ?? []) as { id: string }[]).map((row) => row.id),
    );
    const foreign = value.filter((id) => !owned.has(id));
    if (foreign.length > 0) {
      return `${field} contains ${foreign.length} id(s) not owned by this user`;
    }
  }
  return null;
}

async function createReadingTaskForPaper(
  ctx: AuthContext,
  paper: Record<string, unknown>,
): Promise<void> {
  try {
    const { data: profile } = await ctx.supabaseAdmin
      .from("user_profiles")
      .select("auto_create_reading_tasks")
      .eq("id", ctx.userId)
      .maybeSingle();

    if (profile?.auto_create_reading_tasks === false) return;

    const dueDate = new Date();
    dueDate.setDate(dueDate.getDate() + 7);
    const dueDateString = dueDate.toISOString().split("T")[0];
    const rawTitle = typeof paper.title === "string"
      ? paper.title
      : "Untitled paper";
    const paperTitle = rawTitle.length > 50
      ? `${rawTitle.substring(0, 47)}...`
      : rawTitle;
    const authors = isStringArray(paper.authors) ? paper.authors : [];
    const authorText = authors.length > 0
      ? ` Authors: ${authors.slice(0, 3).join(", ")}${
        authors.length > 3 ? ", et al." : ""
      }`
      : "";

    const { error } = await ctx.supabaseAdmin.from("tasks").insert({
      user_id: ctx.userId,
      title: `Read: ${paperTitle}`,
      description: `Review and take notes on this paper.${authorText}`,
      priority: "medium",
      category: "Reading",
      due_date: dueDateString,
      completed: false,
    });

    if (error) logSideEffectFailure("create reading task", error);
  } catch (err) {
    logSideEffectFailure("create reading task", err);
  }
}

async function createEntity(
  ctx: AuthContext,
  resource: EntityResource,
  payload: Record<string, unknown>,
): Promise<{ data: Record<string, unknown> | null; error: unknown | null }> {
  const config = configFor(resource);

  if (resource === "ideas") {
    const rpcResult = await saveIdeaWithLinks(ctx, payload, null);
    if (!rpcResult.error && rpcResult.data) {
      return { data: publicRow(resource, rpcResult.data), error: null };
    }
    // PR20-84: fail closed for JWT callers — the RPC is authoritative (link
    // ownership checks); silently falling back to a direct insert would bypass
    // them. API-key callers cannot use the JWT-bound RPC, so re-validate link
    // ids before the service-role fallback insert.
    if (ctx.authMode === "jwt") {
      return {
        data: null,
        error: rpcResult.error ?? new Error("save_idea_with_links failed"),
      };
    }
    const fallbackError = validateIdeaLinkFallback(payload);
    if (fallbackError) {
      return { data: null, error: new Error(fallbackError) };
    }
    // P1 Batch 3: shape is valid — now prove the caller owns every linked
    // row before the service-role insert (api-key path only; JWT fails closed
    // above).
    const linkOwnershipError = await verifyIdeaLinkOwnership(ctx, payload);
    if (linkOwnershipError) {
      return { data: null, error: new Error(linkOwnershipError) };
    }
  }

  const { data, error } = await ctx.supabaseAdmin
    .from(config.table)
    .insert(payload)
    .select("*")
    .single();

  const row = data ? publicRow(resource, data) : null;
  if (!error && row && resource === "papers") {
    await createReadingTaskForPaper(ctx, row);
  }

  return { data: row, error: error ?? null };
}

/**
 * Link ids for a keyed idea create, checked the way each unkeyed path checks
 * them: a session create drops ids the caller does not own (as
 * save_idea_with_links does); an API-key create is rejected.
 */
async function checkedIdeaLinks(
  ctx: AuthContext,
  payload: Record<string, unknown>,
): Promise<{ payload: Record<string, unknown>; error: string | null }> {
  const invalid = validateIdeaLinkFallback(payload);
  if (invalid) return { payload, error: invalid };
  if (ctx.authMode !== "jwt") {
    return { payload, error: await verifyIdeaLinkOwnership(ctx, payload) };
  }

  const checked = { ...payload };
  for (
    const [field, table] of [
      ["linked_note_ids", "notes"],
      ["linked_paper_ids", "papers"],
    ] as const
  ) {
    const ids = [...new Set((payload[field] ?? []) as string[])];
    if (ids.length === 0) continue;
    const { data, error } = await ctx.supabaseAdmin
      .from(table)
      .select("id")
      .in("id", ids)
      .eq("user_id", ctx.userId);
    if (error) {
      return { payload, error: `could not verify ${field} ownership` };
    }
    const owned = new Set((data as { id: string }[]).map((row) => row.id));
    checked[field] = ids.filter((id) => owned.has(id.toLowerCase()));
  }
  return { payload: checked, error: null };
}

/** Create or batch create with an Idempotency-Key; `items` is null for one. */
async function handleKeyedCreate(
  ctx: AuthContext,
  req: Request,
  route: EntityRouteMatch,
  corsHeaders: Record<string, string>,
  key: string,
  body: unknown,
  items: unknown[] | null,
): Promise<Response> {
  const { resource } = route;
  const batch = items !== null;
  const failed = (stage: string, error: unknown, details?: string) =>
    internalError(
      `${stage} ${resource} with idempotency key`,
      error,
      `Failed to create ${resource}`,
      corsHeaders,
      details,
    );

  let rows: { index: number; row: Record<string, unknown> }[] = [];
  const errors: { index: number; error: string }[] = [];
  for (const [index, item] of (items ?? [body]).entries()) {
    const validation = validateEntityPayload(
      resource,
      item,
      "create",
      ctx.userId,
    );
    if (validation.ok) rows.push({ index, row: validation.payload });
    else errors.push({ index, error: validation.error });
  }
  if (!batch && errors.length > 0) {
    return errorResponse(
      "VALIDATION_ERROR",
      errors[0].error,
      400,
      corsHeaders,
    );
  }

  const request: KeyedRequest = {
    key,
    operation: `${resource}.${batch ? "batchCreate" : "create"}`,
    requestHash: await hashRequest(body),
  };
  let outcome: KeyedOutcome | null = null;

  if (resource === "ideas") {
    // Linked items may have been deleted since the first request, so replay
    // before checking them again.
    const stored = await findKeyedOutcome(ctx, request);
    if (stored.error) return failed("look up", stored.error);
    outcome = stored.outcome;
    if (!outcome) {
      const checkedRows: typeof rows = [];
      for (const { index, row } of rows) {
        const links = await checkedIdeaLinks(ctx, row);
        if (!links.error) checkedRows.push({ index, row: links.payload });
        else if (batch) errors.push({ index, error: links.error });
        else return failed("check links for", null, links.error);
      }
      rows = checkedRows;
    }
  }

  if (!outcome) {
    const created = await createOnce(ctx, request, {
      table: configFor(resource).table,
      columns: configFor(resource).columns,
      rows,
      errors,
      batch,
    });
    // Without a definite outcome, never fall back to a create that ignores the
    // key: the caller is relying on it.
    if (created.error || !created.outcome) {
      return failed("create", created.error);
    }
    outcome = created.outcome;
  }

  if (outcome.outcome === "mismatch") {
    return errorResponse(
      "CONFLICT",
      "Idempotency-Key was already used for a different request. Use a new key for each new create.",
      409,
      corsHeaders,
    );
  }

  const { data, errors: itemErrors } = outcome.result;
  const replayed = outcome.outcome === "replayed";
  if (!replayed && resource === "papers") {
    for (const paper of data) await createReadingTaskForPaper(ctx, paper);
  }

  const { table } = configFor(resource);
  const replay = replayed ? { idempotent_replay: true } : {};
  const headers = {
    ...corsHeaders,
    ...(replayed ? { "Idempotency-Replayed": "true" } : {}),
  };
  if (batch) {
    await writeAudit(ctx, `${resource}.batch_create`, table, 207, req, {
      requested: items.length,
      created: data.length,
      errors: itemErrors.length,
      ...replay,
    });
    return jsonResponse(
      { data, errors: itemErrors },
      itemErrors.length > 0 ? 207 : 201,
      headers,
    );
  }
  await writeAudit(
    ctx,
    `${resource}.create`,
    `${table}/${data[0].id}`,
    201,
    req,
    replay,
  );
  return jsonResponse({ data: data[0] }, 201, {
    ...headers,
    ...revisionHeaders(data[0]),
  });
}

async function handleCreate(
  ctx: AuthContext,
  req: Request,
  route: EntityRouteMatch,
  corsHeaders: Record<string, string>,
): Promise<Response> {
  const key = readIdempotencyKey(req, corsHeaders);
  if (key instanceof Response) return key;
  const body = await parseJsonBody(req, corsHeaders);
  if (body instanceof Response) return body;
  if (key !== null) {
    return await handleKeyedCreate(
      ctx,
      req,
      route,
      corsHeaders,
      key,
      body,
      null,
    );
  }

  const validation = validateEntityPayload(
    route.resource,
    body,
    "create",
    ctx.userId,
  );
  if (!validation.ok) {
    return errorResponse(
      "VALIDATION_ERROR",
      validation.error,
      400,
      corsHeaders,
    );
  }

  const { data, error } = await createEntity(
    ctx,
    route.resource,
    validation.payload,
  );
  if (error || !data) {
    return internalError(
      `create ${route.resource}`,
      error,
      `Failed to create ${route.resource}`,
      corsHeaders,
      postgrestMessage(error),
    );
  }

  await writeAudit(
    ctx,
    `${route.resource}.create`,
    `${configFor(route.resource).table}/${data.id}`,
    201,
    req,
  );
  return jsonResponse({ data }, 201, {
    ...corsHeaders,
    ...revisionHeaders(data),
  });
}

async function updateIdea(
  ctx: AuthContext,
  id: string,
  patch: Record<string, unknown>,
  revision: string | null,
): Promise<
  {
    data: Record<string, unknown> | null;
    error: unknown | null;
    notFound?: boolean;
  }
> {
  const current = await selectOwnedRow(ctx, "ideas", id, "*");
  if (current.error) return { data: null, error: current.error };
  if (!current.data) return { data: null, error: null, notFound: true };

  const { linked_note_ids: _notes, linked_paper_ids: _papers, ...stored } = current.data;
  const merged = { ...stored, ...patch, user_id: ctx.userId };
  const rpcResult = await saveIdeaWithLinks(ctx, merged, id, revision);
  if (!rpcResult.error && rpcResult.data) {
    return { data: publicRow("ideas", rpcResult.data), error: null };
  }
  if (revision && (rpcResult.error as { code?: string })?.code === "PT412") {
    return { data: null, error: null, notFound: true };
  }
  // PR20-84: fail closed for JWT callers (see createEntity); re-validate the
  // patch link ids before the service-role fallback update for API-key mode.
  if (ctx.authMode === "jwt") {
    return {
      data: null,
      error: rpcResult.error ?? new Error("save_idea_with_links failed"),
      notFound: false,
    };
  }
  const fallbackError = validateIdeaLinkFallback(patch);
  if (fallbackError) {
    return { data: null, error: new Error(fallbackError), notFound: false };
  }
  // P1 Batch 3: ownership check for the api-key fallback update (see
  // createEntity); legit owned links pass unchanged.
  const linkOwnershipError = await verifyIdeaLinkOwnership(ctx, patch);
  if (linkOwnershipError) {
    return {
      data: null,
      error: new Error(linkOwnershipError),
      notFound: false,
    };
  }

  let update = ctx.supabaseAdmin
    .from("ideas")
    .update(patch)
    .eq("id", id)
    .eq("user_id", ctx.userId);
  if (revision) update = update.eq("updated_at", revision);
  const { data, error } = await update.select("*").maybeSingle();

  const row = data ? publicRow("ideas", data) : null;
  return { data: row, error: error ?? null, notFound: !row };
}

async function handleUpdate(
  ctx: AuthContext,
  req: Request,
  route: EntityRouteMatch,
  corsHeaders: Record<string, string>,
): Promise<Response> {
  if (!route.id || !isValidUuid(route.id)) {
    return invalidIdResponse(corsHeaders);
  }
  const revision = requiredRevision(req, corsHeaders);
  if (revision instanceof Response) return revision;
  const body = await parseJsonBody(req, corsHeaders);
  if (body instanceof Response) return body;

  const validation = validateEntityPayload(
    route.resource,
    body,
    "update",
    ctx.userId,
  );
  if (!validation.ok) {
    return errorResponse(
      "VALIDATION_ERROR",
      validation.error,
      400,
      corsHeaders,
    );
  }

  let data: Record<string, unknown> | null;
  let error: unknown | null;
  let notFound = false;

  if (route.resource === "ideas") {
    const result = await updateIdea(
      ctx,
      route.id,
      validation.payload,
      revision,
    );
    data = result.data;
    error = result.error;
    notFound = Boolean(result.notFound);
  } else {
    const config = configFor(route.resource);
    let update = ctx.supabaseAdmin
      .from(config.table)
      .update(validation.payload)
      .eq("id", route.id)
      .eq("user_id", ctx.userId);
    // Part of the UPDATE itself, so two edits from the same revision cannot
    // both match.
    if (revision) update = update.eq("updated_at", revision);
    const result = await update
      .select("*")
      .maybeSingle();
    data = result.data ? publicRow(route.resource, result.data) : null;
    error = result.error ?? null;
    notFound = !result.data;
  }

  if (error) {
    return internalError(
      `update ${route.resource}`,
      error,
      `Failed to update ${route.resource}`,
      corsHeaders,
      postgrestMessage(error),
    );
  }
  if (notFound && revision) {
    // Nothing matched: tell a stale revision apart from a missing item.
    const current = await selectOwnedRow(
      ctx,
      configFor(route.resource).table,
      route.id,
      "id, updated_at",
    );
    if (current.error) {
      return internalError(
        `update ${route.resource} revision lookup`,
        current.error,
        `Failed to update ${route.resource}`,
        corsHeaders,
      );
    }
    if (current.data) return staleRevisionResponse(current.data, corsHeaders);
  }
  if (notFound || !data) {
    return errorResponse(
      "NOT_FOUND",
      `${route.resource} not found`,
      404,
      corsHeaders,
    );
  }

  await writeAudit(
    ctx,
    `${route.resource}.update`,
    `${configFor(route.resource).table}/${route.id}`,
    200,
    req,
  );
  return jsonResponse({ data }, 200, {
    ...corsHeaders,
    ...revisionHeaders(data),
  });
}

async function handleDelete(
  ctx: AuthContext,
  req: Request,
  route: EntityRouteMatch,
  corsHeaders: Record<string, string>,
): Promise<Response> {
  if (!route.id || !isValidUuid(route.id)) {
    return invalidIdResponse(corsHeaders);
  }
  const config = configFor(route.resource);
  const { data, error } = await ctx.supabaseAdmin
    .from(config.table)
    .delete()
    .eq("id", route.id)
    .eq("user_id", ctx.userId)
    .select("id")
    .maybeSingle();

  if (error) {
    return internalError(
      `delete ${route.resource}`,
      error,
      `Failed to delete ${route.resource}`,
      corsHeaders,
      postgrestMessage(error),
    );
  }
  if (!data) {
    return errorResponse(
      "NOT_FOUND",
      `${route.resource} not found`,
      404,
      corsHeaders,
    );
  }

  await writeAudit(
    ctx,
    `${route.resource}.delete`,
    `${config.table}/${route.id}`,
    204,
    req,
  );
  return new Response(null, { status: 204, headers: corsHeaders });
}

async function handleBatchCreate(
  ctx: AuthContext,
  req: Request,
  route: EntityRouteMatch,
  corsHeaders: Record<string, string>,
): Promise<Response> {
  const key = readIdempotencyKey(req, corsHeaders);
  if (key instanceof Response) return key;
  const body = await parseJsonBody(req, corsHeaders);
  if (body instanceof Response) return body;

  const batch = validateBatchItems(body);
  if (!batch.ok) {
    return errorResponse("VALIDATION_ERROR", batch.error, 400, corsHeaders);
  }
  if (key !== null) {
    return await handleKeyedCreate(
      ctx,
      req,
      route,
      corsHeaders,
      key,
      body,
      batch.items,
    );
  }

  const data: unknown[] = [];
  const errors: { index: number; error: string }[] = [];

  for (const [index, item] of batch.items.entries()) {
    const validation = validateEntityPayload(
      route.resource,
      item,
      "create",
      ctx.userId,
    );
    if (!validation.ok) {
      errors.push({ index, error: validation.error });
      continue;
    }

    const created = await createEntity(ctx, route.resource, validation.payload);
    if (created.error || !created.data) {
      errors.push({ index, error: postgrestMessage(created.error) });
      continue;
    }
    data.push(created.data);
  }

  await writeAudit(
    ctx,
    `${route.resource}.batch_create`,
    configFor(route.resource).table,
    207,
    req,
    {
      requested: batch.items.length,
      created: data.length,
      errors: errors.length,
    },
  );

  return jsonResponse(
    { data, errors },
    errors.length > 0 ? 207 : 201,
    corsHeaders,
  );
}

function parseTopicLinkBody(value: unknown):
  | { ok: true; entityType: TopicEntityType; entityId: string }
  | ValidationErr {
  if (!isRecord(value)) {
    return { ok: false, error: "Request body must be a JSON object" };
  }
  const entityType = value.entity_type;
  if (
    entityType !== "note" && entityType !== "paper" && entityType !== "idea"
  ) {
    return {
      ok: false,
      error: "entity_type must be one of: note, paper, idea",
    };
  }
  if (typeof value.entity_id !== "string" || !isValidUuid(value.entity_id)) {
    return { ok: false, error: "entity_id must be a UUID" };
  }
  return { ok: true, entityType, entityId: value.entity_id };
}

async function handleTopicAttachDetach(
  ctx: AuthContext,
  req: Request,
  route: EntityRouteMatch,
  corsHeaders: Record<string, string>,
): Promise<Response> {
  if (!route.id || !isValidUuid(route.id)) {
    return invalidIdResponse(corsHeaders);
  }
  const body = await parseJsonBody(req, corsHeaders);
  if (body instanceof Response) return body;

  const parsed = parseTopicLinkBody(body);
  if (!parsed.ok) {
    return errorResponse("VALIDATION_ERROR", parsed.error, 400, corsHeaders);
  }

  const link = TOPIC_LINKS[parsed.entityType];
  for (const target of [
    { table: "topics", id: route.id, label: "Topic" },
    { table: link.entityTable, id: parsed.entityId, label: "Entity" },
  ]) {
    const { data, error } = await selectOwnedRow(ctx, target.table, target.id);
    const label = target.label.toLowerCase();
    if (error) {
      return internalError(
        `topic link ${label} lookup`,
        error,
        `Failed to lookup ${label}`,
        corsHeaders,
      );
    }
    if (!data) {
      return errorResponse(
        "NOT_FOUND",
        `${target.label} not found`,
        404,
        corsHeaders,
      );
    }
  }

  const action = route.action === "attach" ? "attach" : "detach";
  const { data, error } = action === "attach"
    ? await ctx.supabaseAdmin
      .from(link.table)
      .upsert({
        user_id: ctx.userId,
        topic_id: route.id,
        [link.column]: parsed.entityId,
      }, { onConflict: `topic_id,${link.column}` })
      .select("*")
      .single()
    : await ctx.supabaseAdmin
      .from(link.table)
      .delete()
      .eq("topic_id", route.id)
      .eq(link.column, parsed.entityId)
      .eq("user_id", ctx.userId)
      .select("id")
      .maybeSingle();

  if (error || (action === "attach" && !data)) {
    return internalError(
      `topic ${action}`,
      error,
      `Failed to ${action} topic`,
      corsHeaders,
    );
  }

  // Both entities exist and belong to the caller, so a detach that removed
  // nothing (a retry, or a concurrent detach) still ends in the asked-for state.
  await writeAudit(
    ctx,
    `topics.${action}`,
    `${link.table}/${route.id}/${parsed.entityId}`,
    200,
    req,
    {
      entity_type: parsed.entityType,
      entity_id: parsed.entityId,
      ...(data ? {} : { already_detached: true }),
    },
  );
  return jsonResponse({ data: action === "attach" ? data : { detached: true } }, 200, corsHeaders);
}

export async function handleEntityRoute(
  ctx: AuthContext,
  req: Request,
  path: string,
  corsHeaders: Record<string, string>,
): Promise<Response | null> {
  const route = matchEntityRoute(req.method, path);
  if (!route) return null;

  const denied = requireScopes(
    ctx,
    [requiredScopeForRoute(route)],
    corsHeaders,
  );
  if (denied) return denied;

  switch (route.action) {
    case "list":
      return await handleList(ctx, req, route, corsHeaders);
    case "get":
      return await handleGet(ctx, route, corsHeaders);
    case "create":
      return await handleCreate(ctx, req, route, corsHeaders);
    case "update":
      return await handleUpdate(ctx, req, route, corsHeaders);
    case "delete":
      return await handleDelete(ctx, req, route, corsHeaders);
    case "batchCreate":
      return await handleBatchCreate(ctx, req, route, corsHeaders);
    case "attach":
    case "detach":
      return await handleTopicAttachDetach(ctx, req, route, corsHeaders);
  }
}
