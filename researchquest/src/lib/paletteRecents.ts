/**
 * Opt-in list of results opened from the command palette, per account. It holds
 * only "type:id" strings; titles come from the loaded workspace, so nothing
 * readable stays in storage. A missing key means the person has not opted in.
 */
const MAX_RECENT_RESULTS = 5;
const storageKey = (userId: string) => `rq_palette_recents:${userId}`;

export function readRecentResults(userId: string): string[] | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(storageKey(userId)) ?? "null");
    return Array.isArray(value) ? value.filter((item) => typeof item === "string") : null;
  } catch {
    return null;
  }
}

/** Null opts out and removes the key. */
export function writeRecentResults(userId: string, results: string[] | null): void {
  try {
    if (results) localStorage.setItem(storageKey(userId), JSON.stringify(results));
    else localStorage.removeItem(storageKey(userId));
  } catch {
    // Recents are a convenience; unavailable storage must not break navigation.
  }
}

export function recordRecentResult(userId: string, result: string): void {
  const results = readRecentResults(userId);
  if (!results) return;
  writeRecentResults(
    userId,
    [result, ...results.filter((item) => item !== result)].slice(0, MAX_RECENT_RESULTS),
  );
}

/** Forget what was opened but keep the choice to remember. */
export function clearRecentResults(userId: string): void {
  if (readRecentResults(userId)) writeRecentResults(userId, []);
}
