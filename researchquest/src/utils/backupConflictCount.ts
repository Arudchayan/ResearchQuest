import { supabase } from "../lib/supabase";

/** Count across bounded HEAD requests, never return a partial count on failure. */
export async function countBackupConflicts(table: string, ids: readonly string[], ownerId?: string): Promise<number> {
  const unique = [...new Set(ids)];
  let total = 0;
  // 100 UUIDs fit comfortably beneath an 8 KiB request target.
  for (let start = 0; start < unique.length; start += 100) {
    const batch = unique.slice(start, start + 100);
    const query = supabase.from(table).select("id", { count: "exact", head: true });
    const { count, error } = await (ownerId ? query.eq("user_id", ownerId) : query).in("id", batch);
    if (error) throw error;
    if (count === null || !Number.isSafeInteger(count) || count < 0 || count > batch.length) {
      throw new Error("Could not verify all matching backup records. Try again.");
    }
    total += count;
  }
  return total;
}
