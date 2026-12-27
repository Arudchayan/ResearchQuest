import { compareNewestLibraryRows } from "../lib/libraryContinuation";

/**
 * Newest first by instant (to the microsecond, whatever the offset), then by
 * `id`, so the order never depends on how the rows arrived. Rows without a
 * time come last.
 */
export function sortByUpdatedAt<
  T extends { id?: string; updated_at: string | null | undefined },
>(items: T[]): T[] {
  const key = (item: T) => ({ id: item.id ?? "", updated_at: item.updated_at || null });
  return [...items].sort((a, b) => compareNewestLibraryRows(key(a), key(b)));
}

/** Code-point order, as the database sorts names and ids. Never treats text as a date or a number. */
export function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
