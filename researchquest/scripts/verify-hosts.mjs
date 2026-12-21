#!/usr/bin/env node
/**
 * Read-only release verification of deployed hosts.
 *
 *   node scripts/verify-hosts.mjs --expect-commit <sha> \
 *     --host https://research-quest-wine.vercel.app --host https://rq.arudchayan.com \
 *     [--json receipt.json]
 *
 * Exit 0 when every check passed, 1 on any failure, 2 on bad usage. Human-run
 * against real hosts (nothing in CI reaches them).
 */
import { writeFileSync } from "node:fs";
import { formatHostReport, verifyHosts } from "./lib/host-verify.mjs";

const args = process.argv.slice(2);
const values = (flag) => args.flatMap((a, i) => (a === flag && args[i + 1] ? [args[i + 1]] : []));
const hosts = values("--host");
const [expectCommit] = values("--expect-commit");
const [jsonOut] = values("--json");

if (hosts.length === 0) {
  console.error("usage: verify-hosts.mjs --host <url> [--host <url>] [--expect-commit <sha>] [--json file]");
  process.exit(2);
}
try {
  const report = await verifyHosts(hosts, { expectCommit });
  console.log(formatHostReport(report));
  if (jsonOut) writeFileSync(jsonOut, `${JSON.stringify(report, null, 2)}\n`);
  process.exit(report.status === "fail" ? 1 : 0);
} catch (error) {
  console.error(`verify-hosts FAILED: ${error.message}`);
  process.exit(2);
}
