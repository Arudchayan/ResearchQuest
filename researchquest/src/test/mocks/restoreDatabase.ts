import type { RestorePlan } from "../../utils/restoreWorkspace";
import { jsonbBytes } from "../../utils/jsonbBytes";

type Row = Record<string, unknown> & { id: string; user_id: string };

/** The limit in the migration, not the size the app chooses to send. */
export const SERVER_LIMIT = 20 * 1024 * 1024;

const PARENTS: Record<string, [string, string][]> = {
  topic_quests: [["topic_id", "topics"]],
  topic_notes: [["topic_id", "topics"], ["note_id", "notes"]],
  topic_papers: [["topic_id", "topics"], ["paper_id", "papers"]],
  topic_ideas: [["topic_id", "topics"], ["idea_id", "ideas"]],
};

/**
 * `restore_workspace_backup` as the migration defines it: one transaction, a
 * size limit, IDs unique across accounts, and rows of others out of sight.
 */
export function createRestoreDatabase() {
  let tables: Record<string, Map<string, Row>> = {};
  const calls: RestorePlan[] = [];
  const database = {
    calls,
    /** Answers a call in place of the function; return nothing to let it through. */
    intercept: undefined as ((plan: RestorePlan, call: number) => object | void) | undefined,
    rows: (table: string, owner: string) => [...(tables[table]?.values() ?? [])].filter((row) => row.user_id === owner),
    restore(owner: string, plan: RestorePlan) {
      calls.push(plan);
      const reply = database.intercept?.(plan, calls.length);
      if (reply) return reply;
      const failed = (code: string, message: string) => ({ data: null, error: { code, message } });
      if (jsonbBytes(plan) > SERVER_LIMIT) return failed("22023", "Workspace backup exceeds the restore limit");
      const next = Object.fromEntries(Object.entries(tables).map(([name, rows]) => [name, new Map(rows)]));
      const counts: Record<string, { imported: number; skipped: number }> = {};
      for (const [table, rows] of Object.entries(plan) as [string, Row[]][]) {
        const stored = (next[table] ??= new Map());
        const count = (counts[table] = { imported: 0, skipped: 0 });
        for (const row of rows) {
          if (row.user_id !== owner) return failed("22023", "a row for another account");
          if (!/^[0-9a-f-]{36}$/.test(row.id)) return failed("22P02", "invalid input syntax for type uuid");
          if (stored.has(row.id)) { count.skipped += 1; continue; }
          for (const [column, parent] of PARENTS[table] ?? []) {
            if (next[parent]?.get(String(row[column]))?.user_id !== owner) return failed("23503", `${table}.${column}`);
          }
          stored.set(row.id, structuredClone(row));
          count.imported += 1;
        }
      }
      tables = next;
      const sum = (key: "imported" | "skipped") => Object.values(counts).reduce((total, count) => total + count[key], 0);
      return { data: { imported: sum("imported"), skipped: sum("skipped"), tables: counts }, error: null };
    },
  };
  return database;
}
