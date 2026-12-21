/**
 * Keyset cursors for collection lists.
 *
 * Pages are ordered by `created_at` (newest first, nulls last) with the unique
 * `id` as tie-breaker. Neither column changes when a row is edited, so inserts
 * and updates between pages cannot make a traversal repeat or miss a row.
 */
export interface CursorPosition {
  created_at: string | null;
  id: string;
}

/** Value of `?cursor=` that asks for the first page. */
export const CURSOR_START = "start";

// Both values are interpolated into a PostgREST filter: allow only these shapes.
const TIMESTAMP =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
const ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function isDatabaseTimestamp(value: unknown): value is string {
  return typeof value === "string" && TIMESTAMP.test(value) &&
    !Number.isNaN(Date.parse(value));
}

export function encodeCursor(
  resource: string,
  position: CursorPosition,
): string {
  return btoa(JSON.stringify([1, resource, position.created_at, position.id]))
    .replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

/** Null when the cursor is malformed or was issued for another resource. */
export function decodeCursor(
  resource: string,
  cursor: string,
): CursorPosition | null {
  try {
    const parsed: unknown = JSON.parse(
      atob(cursor.replaceAll("-", "+").replaceAll("_", "/")),
    );
    if (!Array.isArray(parsed) || parsed.length !== 4) return null;
    const [version, issuedFor, createdAt, id] = parsed;
    if (version !== 1 || issuedFor !== resource) return null;
    if (typeof id !== "string" || !ID.test(id)) return null;
    if (createdAt !== null && !isDatabaseTimestamp(createdAt)) return null;
    return { created_at: createdAt, id };
  } catch {
    return null;
  }
}

/** PostgREST `or` filter selecting the rows after `position`. */
export function afterCursorFilter({ created_at, id }: CursorPosition): string {
  if (created_at === null) return `and(created_at.is.null,id.gt."${id}")`;
  return [
    `created_at.lt."${created_at}"`,
    `and(created_at.eq."${created_at}",id.gt."${id}")`,
    "created_at.is.null",
  ].join(",");
}
