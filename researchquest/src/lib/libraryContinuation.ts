/** Keyset for updated_at DESC NULLS LAST, then id ASC. */
export interface LibraryContinuation {
  id: string;
  updated_at: string | null;
}

const databaseTimestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
const stableId = /^[0-9a-zA-Z-]{1,128}$/;

export function libraryContinuationFilter({ id, updated_at }: LibraryContinuation): string {
  if (!stableId.test(id) || (updated_at !== null && (!databaseTimestamp.test(updated_at) || !Number.isFinite(Date.parse(updated_at))))) {
    throw new Error("Invalid library continuation");
  }
  if (updated_at === null) return `and(updated_at.is.null,id.gt."${id}")`;
  return [
    `updated_at.lt."${updated_at}"`,
    `and(updated_at.eq."${updated_at}",id.gt."${id}")`,
    "updated_at.is.null",
  ].join(",");
}

export function continuationAfterPage(page: readonly LibraryContinuation[], size: number) {
  const last = page[page.length - 1];
  return page.length >= size && last ? { id: last.id, updated_at: last.updated_at } : null;
}

function subMillisecond(value: string) {
  return Number(/\.(\d{4,6})/.exec(value)?.[1]?.padEnd(6, "0").slice(3) ?? 0);
}

export function compareNewestLibraryRows(a: LibraryContinuation, b: LibraryContinuation) {
  if (a.updated_at === null && b.updated_at !== null) return 1;
  if (a.updated_at !== null && b.updated_at === null) return -1;
  if (a.updated_at && b.updated_at) {
    const byTime = Date.parse(b.updated_at) - Date.parse(a.updated_at) ||
      subMillisecond(b.updated_at) - subMillisecond(a.updated_at);
    if (byTime) return byTime;
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function mergeLibraryPage<T extends LibraryContinuation>(displayed: readonly T[], page: readonly T[]) {
  const rows = new Map(page.map(row => [row.id, row]));
  for (const row of displayed) rows.set(row.id, row);
  return Array.from(rows.values()).sort(compareNewestLibraryRows);
}
