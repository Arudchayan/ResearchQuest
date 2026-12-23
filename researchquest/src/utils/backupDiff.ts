import { supabase } from "../lib/supabase";
import { canonicalJson } from "./backupIntegrity";

type Row = Record<string, unknown> & { id: string };
export type DiffCheck = { table: string; rows: unknown[] };
export type RecordDiff = { table: string; id: string; name: string; fields: { field: string; current: string; backup: string }[] };

const MAX_RECORDS = 20;
const MAX_FIELDS = 10;
/** The account and the last-saved time are not content. */
const IGNORED = new Set(["id", "user_id", "updated_at"]);

const text = (value: unknown) => value == null || value === "" ? "(empty)"
  : typeof value === "string" ? value : canonicalJson(value);

/** A short window that starts just before the first character that differs. */
function excerpts(current: string, backup: string): [string, string] {
  let at = 0;
  while (at < current.length && current[at] === backup[at]) at++;
  const start = Math.max(0, at - 40);
  const cut = (value: string) => `${start ? "…" : ""}${value.slice(start, start + 160)}${value.length > start + 160 ? "…" : ""}`;
  return [cut(current), cut(backup)];
}

/**
 * Read-only comparison of backup rows with this account's rows of the same ID.
 * Nothing is written: a restore still keeps the current row.
 */
export async function compareBackupRows(checks: readonly DiffCheck[], ownerId: string) {
  const records: RecordDiff[] = [];
  let differing = 0;
  let identical = 0;
  for (const { table, rows } of checks) {
    const backup = new Map((rows as Row[]).map((row) => [String(row.id).toLowerCase(), row]));
    const ids = [...backup.keys()];
    for (let start = 0; start < ids.length; start += 100) {
      const { data, error } = await supabase.from(table).select("*").eq("user_id", ownerId).in("id", ids.slice(start, start + 100));
      if (error || !data) throw new Error("Could not read the current records.");
      for (const current of data as Row[]) {
        const saved = backup.get(current.id.toLowerCase());
        if (!saved) continue;
        const changed = Object.keys(saved).filter((field) => !IGNORED.has(field)
          && canonicalJson(saved[field] ?? null) !== canonicalJson(current[field] ?? null));
        if (!changed.length) { identical++; continue; }
        differing++;
        if (records.length >= MAX_RECORDS) continue;
        records.push({
          table, id: current.id, name: text(current.title ?? current.name).slice(0, 80),
          fields: changed.slice(0, MAX_FIELDS).map((field) => {
            const [now, then] = excerpts(text(current[field]), text(saved[field]));
            return { field: field.slice(0, 40), current: now, backup: then };
          }),
        });
      }
    }
  }
  return { records, differing, identical };
}
