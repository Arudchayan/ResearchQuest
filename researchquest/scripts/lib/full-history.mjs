/**
 * Rebuild production's schema from the repository, starting at the first
 * migration instead of the 1765500000 window `migration-replay.mjs` uses.
 *
 * The base tables were created by hand on the live project (`create_base_schema`
 * and `create_planner_tables` in MIGRATION_HISTORY_MAP.md), so their original
 * shape is inferred: the `supabase/tables` snapshots minus every column a
 * recorded migration adds later. Each file then runs in the recorded live order;
 * files the map marks as never applied are left out, as they were live.
 */
import path from "node:path";
import { buildOrders, fileVersion, readHistoryMap } from "./migration-history.mjs";
import { applyMigration } from "./migration-replay.mjs";
import {
  MIGRATIONS_DIR,
  applyTableSnapshots,
  readText,
  repoMigrationFiles,
  tablesCreatedByReplay,
} from "./scratch-pg.mjs";

/**
 * Columns a migration adds "if not exists" although an earlier one already
 * indexes them, so the base schema must have had them.
 */
const IN_BASE_SCHEMA = new Set(["topics.user_id"]);

/** `table.column` names added by the given migrations. */
export function addedColumns(files, dir = MIGRATIONS_DIR) {
  const added = new Set();
  for (const file of files) {
    const sql = readText(path.join(dir, file)).replace(/--.*$|\/\*[\s\S]*?\*\//gm, "");
    const alters = sql.matchAll(
      /\bALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?(?:public\.)?"?(\w+)"?([^;]*)/gi,
    );
    for (const [, table, actions] of alters) {
      for (const [, column] of actions.matchAll(/\bADD\s+COLUMN\s+(?:IF\s+NOT\s+EXISTS\s+)?"?(\w+)"?/gi)) {
        added.add(`${table.toLowerCase()}.${column.toLowerCase()}`);
      }
    }
  }
  return added;
}

/**
 * @param {import("./scratch-pg.mjs").Scratch} scratch a cluster started with `bootstrap: "platform"`
 * @param {{ through?: number }} [opts] stop after this version (default: every file)
 * @returns {{ applied: string[]; superseded: string[] }}
 */
export function replayFullHistory(scratch, opts = {}) {
  const through = opts.through ?? Infinity;
  const { live, superseded } = buildOrders(repoMigrationFiles(), readHistoryMap().rows);
  const applied = live.filter((file) => fileVersion(file) <= through);

  const created = applyTableSnapshots(scratch, undefined, { skipTables: tablesCreatedByReplay(live) });
  for (const name of addedColumns(live)) {
    const [table, column] = name.split(".");
    if (created.includes(table) && !IN_BASE_SCHEMA.has(name)) {
      scratch.execFile(`ALTER TABLE public."${table}" DROP COLUMN IF EXISTS "${column}" CASCADE;`);
    }
  }
  for (const file of applied) {
    const step = applyMigration(scratch, MIGRATIONS_DIR, file);
    if (step.status === "failed") throw new Error(`history replay: ${file}: ${step.error}`);
  }
  return { applied, superseded };
}
