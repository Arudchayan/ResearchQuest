#!/usr/bin/env node
/**
 * Set up the schema of a new, empty Supabase project:
 *
 *   pnpm run db:bootstrap -- --database-url "$NEW_PROJECT_DATABASE_URL"
 *
 * Runs in one transaction and refuses a database that already has tables, so it
 * cannot change an existing environment. The connection string is never printed.
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { newEnvironmentSql } from "./lib/baseline.mjs";
import { findPgBin } from "./lib/scratch-pg.mjs";

const at = process.argv.indexOf("--database-url");
const url = at > -1 ? process.argv[at + 1] : undefined;
if (!url) {
  console.error('usage: pnpm run db:bootstrap -- --database-url "$NEW_PROJECT_DATABASE_URL"');
  process.exit(2);
}
const bin = findPgBin();
if (!bin) {
  console.error("db:bootstrap needs psql: install a PostgreSQL client or set RQ_PG_BIN");
  process.exit(2);
}
const result = spawnSync(
  path.join(bin, "psql"),
  [url, "--no-psqlrc", "--quiet", "--single-transaction", "-v", "ON_ERROR_STOP=1", "-f", "-"],
  { input: newEnvironmentSql(), stdio: ["pipe", "ignore", "inherit"] },
);
if (result.status !== 0) {
  console.error("Nothing was changed: the setup runs in one transaction.");
  process.exit(1);
}
console.log("The database is ready. Later changes go in with `supabase db push`.");
