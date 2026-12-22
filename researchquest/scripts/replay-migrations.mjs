#!/usr/bin/env node
/**
 * Replay supabase/migrations on scratch PostgreSQL clusters in repository
 * order and in the live apply order recorded in MIGRATION_HISTORY_MAP.md, and
 * compare the resulting schema contract (issue #931).
 *
 * Needs a local PostgreSQL (CI installs 17; set RQ_PG_BIN to override). No
 * Supabase project, secrets or network.
 *
 * Run: `pnpm run check:migration-replay [--from <version>]`
 */
import {
  DEFAULT_REPLAY_FROM,
  compareOrders,
  formatReplayReport,
} from "./lib/migration-replay.mjs";
import { readHistoryMap } from "./lib/migration-history.mjs";
import { PG_AVAILABLE } from "./lib/scratch-pg.mjs";

if (!PG_AVAILABLE) {
  console.error("migration replay: no local PostgreSQL found (install postgresql-17 or set RQ_PG_BIN).");
  process.exit(2);
}
const fromIdx = process.argv.indexOf("--from");
const from = fromIdx > -1 ? Number(process.argv[fromIdx + 1]) : DEFAULT_REPLAY_FROM;
const result = compareOrders(readHistoryMap(), { from });
console.log(formatReplayReport(result));
process.exit(result.ok ? 0 : 1);
