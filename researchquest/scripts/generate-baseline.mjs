#!/usr/bin/env node
/**
 * Rewrite supabase/baseline.sql from the replayed migration history.
 *
 * Only needed to fold newer migrations into the baseline; new migrations work
 * without it, because `db:bootstrap` applies them after the baseline.
 *
 * Run: `pnpm run db:baseline`, then `pnpm run check:new-environment`.
 */
import { writeFileSync } from "node:fs";
import { BASELINE_FILE, renderBaseline } from "./lib/baseline.mjs";
import { replayFullHistory } from "./lib/full-history.mjs";
import { fileVersion } from "./lib/migration-history.mjs";
import { repoMigrationFiles, startScratch } from "./lib/scratch-pg.mjs";

const through = Math.max(...repoMigrationFiles().map(fileVersion));
const scratch = startScratch({ bootstrap: "platform" });
try {
  replayFullHistory(scratch);
  writeFileSync(BASELINE_FILE, renderBaseline(scratch, through));
} finally {
  scratch.stop();
}
console.log(`supabase/baseline.sql now covers migrations through ${through}`);
