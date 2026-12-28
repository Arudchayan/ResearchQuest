#!/usr/bin/env node
/**
 * Prove that a new environment can be built from this repository and ends up
 * with production's schema.
 *
 * Builds an empty database with the `db:bootstrap` command, replays the whole
 * recorded migration history on another, and compares columns, constraints,
 * indexes, functions, policies, triggers, grants and realtime membership. The
 * build runs twice, because Supabase projects differ in whether they grant new
 * objects to the API roles by default.
 *
 * Run: `pnpm run check:new-environment` (needs a local PostgreSQL; no network)
 */
import { compareNewEnvironment } from "./lib/new-environment.mjs";
import { PG_AVAILABLE } from "./lib/scratch-pg.mjs";

if (!PG_AVAILABLE) {
  console.error("new environment: no local PostgreSQL found (install postgresql-17 or set RQ_PG_BIN).");
  process.exit(2);
}
const { server, counts, builds } = compareNewEnvironment();
console.log(`PostgreSQL ${server}; recorded history gives: ${Object.entries(counts).map(([k, n]) => `${n} ${k}`).join(", ")}`);
let ok = true;
for (const { label, onlyInHistory, onlyInNew } of builds) {
  const same = onlyInHistory.length === 0 && onlyInNew.length === 0;
  ok &&= same;
  console.log(`${same ? "PASS" : "FAIL"} empty project, ${label}`);
  for (const fact of onlyInHistory) console.log(`  missing in a new environment: ${fact}`);
  for (const fact of onlyInNew) console.log(`  only in a new environment: ${fact}`);
}
process.exit(ok ? 0 : 1);
