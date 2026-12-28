/**
 * Replay migrations on scratch databases in two independent orders and
 * compare the resulting schema contract (#931).
 *
 *  - repo order: filename order — what `supabase db push`
 *    sends an existing project;
 *  - live order: the order recorded in MIGRATION_HISTORY_MAP.md — what an
 *    upgraded environment actually saw.
 *
 * Each order gets its own fresh cluster-level baseline, so a migration that
 * only fails in one order fails only that order's result. Migrations older
 * than `from` are represented by the baseline (bootstrap + supabase/tables
 * snapshots) because the original base schema was created live and has no
 * migration file. Tables first created inside the window are left to their
 * migration, then checked against their snapshot file.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  MIGRATIONS_DIR,
  applyTableSnapshots,
  lastErrorLine,
  repoMigrationFiles,
  snapshotShapeProblems,
  startScratch,
  tablesCreatedByReplay,
} from "./scratch-pg.mjs";
import { buildOrders } from "./migration-history.mjs";
import { diffProjections, projectSchema } from "./schema-projection.mjs";

/** Default start of the replayed window (first file in the live-order batch). */
export const DEFAULT_REPLAY_FROM = 1765500000;

/**
 * Differences between the scratch server and the PG17 CI/live servers that
 * the migration text cannot be blamed for. PostgreSQL 17 added the MAINTAIN
 * privilege, so on PG16 `REVOKE ... MAINTAIN` is a syntax error; locally the
 * keyword is stripped and the step reports `adjusted`. CI runs PG17 and never
 * takes this path.
 */
const SERVER_ADJUSTMENTS = [
  {
    major: 17,
    pattern: /unrecognized privilege type "maintain"/i,
    reason: "PG<17 scratch server: MAINTAIN privilege keyword removed",
    rewrite: (sql) => sql.replace(/,\s*MAINTAIN\b/g, ""),
  },
];

export function serverMajor(scratch) {
  return Number(scratch.exec("SHOW server_version_num").trim().slice(0, 2));
}

/**
 * Apply one migration file; retry once with a server-limit adjustment.
 * @returns {{ file: string; status: "ok" | "adjusted" | "failed"; error?: string }}
 */
export function applyMigration(scratch, dir, file, major = serverMajor(scratch)) {
  const full = path.join(dir, file);
  try {
    scratch.applyFile(full);
    return { file, status: "ok" };
  } catch (error) {
    const message = String(error.message);
    const adj = SERVER_ADJUSTMENTS.find((a) => major < a.major && a.pattern.test(message));
    if (adj) {
      try {
        // The failed attempt may have partially applied; migrations are replayed
        // on a fresh scratch so re-running the rewritten file is the same as a
        // clean run for the statements before the keyword.
        scratch.execFile(adj.rewrite(readFileSync(full, "utf8")));
        return { file, status: "adjusted", error: adj.reason };
      } catch (retryError) {
        return { file, status: "failed", error: lastErrorLine(String(retryError.message)) };
      }
    }
    return { file, status: "failed", error: lastErrorLine(message) };
  }
}

/**
 * @param {string[]} order migration filenames, in apply order
 * @param {{ migrationsDir?: string; tablesDir?: string; scratch?: import("./scratch-pg.mjs").Scratch; keep?: boolean }} [opts]
 */
export function replayOrder(order, opts = {}) {
  const dir = opts.migrationsDir ?? MIGRATIONS_DIR;
  const scratch = opts.scratch ?? startScratch();
  try {
    const created = tablesCreatedByReplay(order, dir);
    applyTableSnapshots(scratch, opts.tablesDir, { skipTables: created });
    const major = serverMajor(scratch);
    const steps = order.map((file) => applyMigration(scratch, dir, file, major));
    const applied = steps.every((s) => s.status !== "failed");
    // A failed step leaves tables missing or half-shaped; report only the step.
    const shapeProblems = applied ? snapshotShapeProblems(scratch, created, opts.tablesDir) : [];
    return {
      steps,
      shapeProblems,
      ok: applied && shapeProblems.length === 0,
      projection: projectSchema(scratch),
      scratch: opts.keep ? scratch : undefined,
    };
  } finally {
    if (!opts.keep) scratch.stop();
  }
}

/**
 * @param {{ rows: import("./migration-history.mjs").MapRow[] }} map
 * @param {{ migrationsDir?: string; tablesDir?: string; from?: number; files?: string[] }} [opts]
 */
export function compareOrders(map, opts = {}) {
  const dir = opts.migrationsDir ?? MIGRATIONS_DIR;
  const files = opts.files ?? repoMigrationFiles(dir);
  const orders = buildOrders(files, map.rows, { from: opts.from ?? DEFAULT_REPLAY_FROM });
  const repo = replayOrder(orders.repo, { migrationsDir: dir, tablesDir: opts.tablesDir });
  const live = replayOrder(orders.live, { migrationsDir: dir, tablesDir: opts.tablesDir });
  const contractDiff = diffProjections(repo.projection, live.projection);
  return {
    orders,
    repo,
    live,
    contractDiff,
    ok:
      repo.ok &&
      live.ok &&
      contractDiff.onlyInA.length === 0 &&
      contractDiff.onlyInB.length === 0,
  };
}

/** Human-readable report; failures name the order that broke. */
export function formatReplayReport(result) {
  const lines = [];
  for (const [label, run] of [["repo order (existing project)", result.repo], ["live order (recorded upgrade path)", result.live]]) {
    lines.push(`${run.ok ? "PASS" : "FAIL"} ${label}`);
    for (const s of run.steps) {
      if (s.status !== "ok") lines.push(`  ${s.status.toUpperCase()} ${s.file}: ${s.error}`);
    }
    for (const p of run.shapeProblems) lines.push(`  SHAPE ${p}`);
  }
  if (result.orders.live.join() !== result.orders.repo.join()) {
    lines.push(`orders differ: live = ${result.orders.live.join(" -> ")}`);
  }
  for (const f of result.contractDiff.onlyInA) lines.push(`  only after repo order: ${f}`);
  for (const f of result.contractDiff.onlyInB) lines.push(`  only after live order: ${f}`);
  lines.push(result.ok ? "migration replay OK: both orders reach the same contract." : "migration replay FAILED.");
  return lines.join("\n");
}
