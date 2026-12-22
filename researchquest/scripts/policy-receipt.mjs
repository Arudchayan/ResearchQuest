#!/usr/bin/env node
/**
 * Release receipt for deployed permissive RLS policies (#1071).
 *
 *   node scripts/policy-receipt.mjs --input inventory.json
 *   node scripts/policy-receipt.mjs --database-url "$STAGING_DATABASE_URL"
 *   node scripts/policy-receipt.mjs --socket-dir <dir>      (scratch cluster)
 *
 * Runs the runbook's read-only inventory (inside a READ ONLY transaction) or
 * reads its JSON result, applies supabase/policy-waivers.json and prints the
 * receipt. Exit 1 on an unexpected policy, an expired waiver, or a waiver
 * missing its owner/expiry/reason. The connection string is never printed.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { POLICY_INVENTORY_SQL, buildPolicyReceipt, formatPolicyReceipt, loadWaivers } from "./lib/policy-receipt.mjs";
import { findPgBin } from "./lib/scratch-pg.mjs";

const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : undefined;
};

let rows;
const input = arg("--input");
if (input) {
  rows = JSON.parse(readFileSync(input, "utf8"));
} else {
  const bin = findPgBin();
  if (!bin) {
    console.error("policy receipt: psql not found (set RQ_PG_BIN) — or pass --input <inventory.json>");
    process.exit(2);
  }
  const url = arg("--database-url");
  const sock = arg("--socket-dir");
  if (!url && !sock) {
    console.error("usage: policy-receipt.mjs (--input file | --database-url url | --socket-dir dir)");
    process.exit(2);
  }
  const target = url ? [url] : ["-h", sock, "-U", "postgres", "-d", "postgres"];
  const sql = `BEGIN READ ONLY; SELECT COALESCE(jsonb_agg(to_jsonb(t)), '[]'::jsonb)::text FROM (${POLICY_INVENTORY_SQL}) t; ROLLBACK;`;
  const out = execFileSync(path.join(bin, "psql"), [...target, "--no-psqlrc", "-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1", "-c", sql], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });
  rows = JSON.parse(out.split("\n").filter((l) => l.startsWith("[")).join(""));
}

const today = arg("--today") ?? new Date().toISOString().slice(0, 10);
const receipt = buildPolicyReceipt({ rows, waivers: loadWaivers(), today });
console.log(formatPolicyReceipt(receipt));
process.exit(receipt.ok ? 0 : 1);
