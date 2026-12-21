/**
 * Opt-in optimistic concurrency for entity updates.
 *
 * An entity's revision is its `updated_at`, which a database trigger changes on
 * every update. Clients send it back in `If-Match`; the update then carries it
 * as a condition, so the database decides which of two edits came first.
 */
import { isDatabaseTimestamp } from "./cursor.ts";
import { errorResponse } from "./http.ts";

/** `ETag` header for an entity, or nothing when it has no usable revision. */
export function revisionHeaders(
  row: Record<string, unknown>,
): Record<string, string> {
  return isDatabaseTimestamp(row.updated_at)
    ? { ETag: `"${row.updated_at}"` }
    : {};
}

/**
 * The revision the caller requires, null when the update is unconditional (no
 * header, or `*`), or a 400 for anything that could not match a revision.
 */
export function requiredRevision(
  req: Request,
  corsHeaders: Record<string, string>,
): string | null | Response {
  const header = req.headers.get("If-Match")?.trim();
  if (header === undefined || header === "*") return null;
  // Proxies may mark an ETag weak when they compress a response; the value
  // still names the same revision. A bare updated_at is accepted too.
  const revision = header.replace(/^W\//, "").replace(/^"(.*)"$/, "$1");
  if (!isDatabaseTimestamp(revision)) {
    return errorResponse(
      "VALIDATION_ERROR",
      "If-Match must be one ETag (or updated_at value) returned by this API",
      400,
      corsHeaders,
    );
  }
  return revision;
}

/** 412 that tells the caller which revision to fetch and reapply against. */
export function staleRevisionResponse(
  row: Record<string, unknown>,
  corsHeaders: Record<string, string>,
): Response {
  return errorResponse(
    "PRECONDITION_FAILED",
    "This item changed after the revision you sent. Fetch it again, reapply your edit and retry.",
    412,
    { ...corsHeaders, ...revisionHeaders(row) },
    { current_revision: row.updated_at ?? null },
  );
}
