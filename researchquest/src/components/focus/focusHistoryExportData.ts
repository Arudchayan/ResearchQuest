import { supabase } from "../../lib/supabase";

export interface FocusExportRange {
  from: string;
  to: string;
  start: string;
  end: string;
  timeZone: string;
}
export interface ExportedFocusSession {
  id: string;
  duration_seconds: number;
  target_type: string | null;
  completed_at: string;
}

export function focusExportDay(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function localMidnight(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  if (year < 1000 || year > 9998) return null;
  const date = new Date(year, month - 1, day);
  return focusExportDay(date) === value ? date : null;
}

/** Inclusive local calendar dates; an exclusive next-midnight boundary handles DST. */
export function focusExportRange(from: string, to: string): FocusExportRange | null {
  const start = localMidnight(from);
  const end = localMidnight(to);
  if (!start || !end || start > end) return null;
  end.setDate(end.getDate() + 1);
  end.setHours(0, 0, 0, 0);
  return { from, to, start: start.toISOString(), end: end.toISOString(),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone };
}

/** Fail closed on partial pages, mismatched owners/ranges or duplicates. */
export async function readFocusExport(
  owner: string,
  range: FocusExportRange,
  signal: AbortSignal,
): Promise<ExportedFocusSession[]> {
  if (!owner) throw new Error("Sign in before exporting Focus history.");
  const rows: ExportedFocusSession[] = [];
  const ids = new Set<string>();
  let expected: number | null = null;
  while (expected === null || rows.length < expected) {
    signal.throwIfAborted();
    const { data, count, error } = await supabase.from("focus_sessions")
      .select("id,user_id,duration_seconds,target_type,completed_at", { count: "exact" })
      .eq("user_id", owner).gte("completed_at", range.start).lt("completed_at", range.end)
      .order("id", { ascending: true }).range(rows.length, rows.length + 499);
    signal.throwIfAborted();
    if (error || !Array.isArray(data) || typeof count !== "number" ||
      !Number.isSafeInteger(count) || count < 0 || (expected !== null && count !== expected)) {
      throw new Error("Could not read complete Focus history. Try again.");
    }
    expected = count;
    if ((!data.length && rows.length < expected) || rows.length + data.length > expected) {
      throw new Error("Focus history changed while loading. Try again.");
    }
    for (const row of data) {
      const at = typeof row.completed_at === "string" ? Date.parse(row.completed_at) : NaN;
      if (row.user_id !== owner || typeof row.id !== "string" || !row.id || ids.has(row.id) ||
        !Number.isSafeInteger(row.duration_seconds) || row.duration_seconds < 0 ||
        !Number.isFinite(at) || at < Date.parse(range.start) || at >= Date.parse(range.end) ||
        (row.target_type != null && typeof row.target_type !== "string")) {
        throw new Error("Focus history was incomplete or changed. Try again.");
      }
      ids.add(row.id);
      rows.push({ id: row.id, duration_seconds: row.duration_seconds,
        target_type: row.target_type ?? null, completed_at: new Date(at).toISOString() });
    }
  }
  return rows.sort((a, b) => a.completed_at.localeCompare(b.completed_at) || a.id.localeCompare(b.id));
}
