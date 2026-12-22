#!/usr/bin/env node
/**
 * Create the compatibility and rollback record for a promoted release.
 *
 *   node scripts/compat-record.mjs --frontend-sha <sha> --functions deployed.json \
 *     [--previous previous-record.json] [--out record.json]
 *
 * Read-only. With --previous it names the frontend to roll back to, checks the
 * API contract and function modes, and lists forward-only migrations; exit 1
 * when that rollback is not compatible. Without it the rollback section is
 * reported as not evaluated.
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildCompatRecord, formatCompatRecord } from "./lib/compat-record.mjs";

const args = process.argv.slice(2);
const arg = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

try {
  if (!arg("--frontend-sha") || !arg("--functions")) {
    console.error("usage: compat-record.mjs --frontend-sha <sha> --functions deployed.json [--previous record.json] [--out file]");
    process.exit(2);
  }
  const record = buildCompatRecord({
    frontendSha: arg("--frontend-sha"),
    repoRoot,
    deployed: JSON.parse(readFileSync(arg("--functions"), "utf8")),
    previous: arg("--previous") ? JSON.parse(readFileSync(arg("--previous"), "utf8")) : undefined,
  });
  console.log(formatCompatRecord(record));
  if (arg("--out")) writeFileSync(arg("--out"), `${JSON.stringify(record, null, 2)}\n`);
  process.exit(record.rollback && !record.rollback.compatible ? 1 : 0);
} catch (error) {
  console.error(`compat record FAILED: ${error.message}`);
  process.exit(2);
}
