/**
 * Opt-in safe retries for entity creates (`Idempotency-Key`).
 *
 * The guarantee lives in the database: api_create_idempotent claims the key,
 * inserts the rows and stores the result in one transaction. This module only
 * reads the header, fingerprints the request and calls it.
 */
import type { AuthContext } from "./auth.ts";
import { errorResponse, sha256Hex } from "./http.ts";

export interface CreateResult {
  data: Record<string, unknown>[];
  errors: { index: number; error: string }[];
}

export interface KeyedRequest {
  key: string;
  operation: string;
  requestHash: string;
}

export type KeyedOutcome =
  | { outcome: "created" | "replayed"; result: CreateResult }
  | { outcome: "mismatch" };

/** The caller's key, null when none was sent, or a 400 when it is unusable. */
export function readIdempotencyKey(
  req: Request,
  corsHeaders: Record<string, string>,
): string | null | Response {
  const key = req.headers.get("Idempotency-Key");
  if (key === null) return null;
  if (!/^[\x20-\x7e]{1,255}$/.test(key)) {
    return errorResponse(
      "VALIDATION_ERROR",
      "Idempotency-Key must be 1-255 printable ASCII characters",
      400,
      corsHeaders,
    );
  }
  return key;
}

/** Sorts object keys, since a retry may serialize them in another order. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (typeof value !== "object" || value === null) return value;
  const entries = Object.entries(value)
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([name, entry]) => [name, canonical(entry)]);
  return { object: entries }; // keeps an object distinct from an equal array
}

/** Fingerprint of the parsed body: the same JSON value gives the same hash. */
export function hashRequest(body: unknown): Promise<string> {
  return sha256Hex(JSON.stringify(canonical(body)));
}

/** Keys are private to one user and one credential; see the migration. */
function credentialOf(ctx: AuthContext): string {
  return ctx.apiKeyId ?? "session";
}

/**
 * The stored outcome of an earlier request, if any. Only a shortcut for checks
 * that must not run again on a retry; createOnce makes the decision that counts.
 */
export async function findKeyedOutcome(
  ctx: AuthContext,
  request: KeyedRequest,
): Promise<{ outcome: KeyedOutcome | null; error: unknown }> {
  const { data, error } = await ctx.supabaseAdmin
    .from("api_idempotency_keys")
    .select("request_hash, result")
    .eq("user_id", ctx.userId)
    .eq("credential", credentialOf(ctx))
    .eq("operation", request.operation)
    .eq("idempotency_key", request.key)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  if (error || !data) return { outcome: null, error };
  return {
    outcome: data.request_hash === request.requestHash
      ? { outcome: "replayed", result: data.result as CreateResult }
      : { outcome: "mismatch" },
    error: null,
  };
}

export async function createOnce(
  ctx: AuthContext,
  request: KeyedRequest,
  create: {
    table: string;
    columns: string[];
    rows: { index: number; row: Record<string, unknown> }[];
    errors: CreateResult["errors"];
    batch: boolean;
  },
): Promise<{ outcome: KeyedOutcome | null; error: unknown }> {
  const { data, error } = await ctx.supabaseAdmin.rpc("api_create_idempotent", {
    p_user_id: ctx.userId,
    p_credential: credentialOf(ctx),
    p_operation: request.operation,
    p_idempotency_key: request.key,
    p_request_hash: request.requestHash,
    p_table: create.table,
    p_columns: create.columns,
    p_rows: create.rows,
    p_errors: create.errors,
    p_batch: create.batch,
  });
  return { outcome: (data as KeyedOutcome | null) ?? null, error };
}
