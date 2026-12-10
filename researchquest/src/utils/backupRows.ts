import { supabase } from "../lib/supabase";

export async function readOwnedRows<T extends { id: string; user_id: string }>(table: string, userId: string): Promise<T[]> {
  const rows: T[] = [];
  const ids = new Set<string>();
  let expected: number | null = null;
  // Use the actual page length (the server may cap ranges below 500).
  while (expected === null || rows.length < expected) {
    const { data, count, error } = await supabase.from(table)
      .select("*", { count: "exact" }).eq("user_id", userId)
      .order("id", { ascending: true }).range(rows.length, rows.length + 499);
    if (error || !data || count === null || (expected !== null && count !== expected)) {
      throw new Error(`Could not read a complete backup of ${table}. Try again.`);
    }
    expected = count;
    if ((!data.length && rows.length < expected) || rows.length + data.length > expected) {
      throw new Error(`The ${table} backup is incomplete. Try again.`);
    }
    for (const row of data as T[]) {
      if (row.user_id !== userId || typeof row.id !== "string" || !row.id || ids.has(row.id)) {
        throw new Error(`The ${table} backup changed while loading. Try again.`);
      }
      ids.add(row.id);
      rows.push(row);
    }
  }
  return rows;
}
