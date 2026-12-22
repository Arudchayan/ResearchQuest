#!/usr/bin/env node
/**
 * Read-only ledger proposal (#1069).
 *
 *   psql ... -c "select version, name from supabase_migrations.schema_migrations order by version" \
 *     | node scripts/migration-ledger.mjs --live -
 *   node scripts/migration-ledger.mjs --live live-dump.txt
 *
 * Reads a dump (file or stdin) and the repo; prints proposed rows for
 * supabase/MIGRATION_HISTORY_MAP.md plus flags for missing / ambiguous names.
 * It has no database connection and writes nothing. Exit 1 when flags exist.
 */
import { readFileSync } from "node:fs";
import { parseLiveDump, readHistoryMap } from "./lib/migration-history.mjs";
import { formatLedgerProposal, proposeLedger } from "./lib/migration-ledger.mjs";
import { repoMigrationFiles } from "./lib/scratch-pg.mjs";

const idx = process.argv.indexOf("--live");
const source = idx > -1 ? process.argv[idx + 1] : undefined;
if (!source) {
  console.error("usage: migration-ledger.mjs --live <dump-file | ->");
  process.exit(2);
}
const text = source === "-" ? readFileSync(0, "utf8") : readFileSync(source, "utf8");
const map = readHistoryMap();
const proposal = proposeLedger({
  files: repoMigrationFiles(),
  rows: map.rows,
  liveOnly: map.liveOnly,
  live: parseLiveDump(text),
});
console.log(formatLedgerProposal(proposal));
process.exit(proposal.ok ? 0 : 1);
