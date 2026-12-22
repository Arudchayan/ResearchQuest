#!/usr/bin/env node
/**
 * Read-only release verification of deployed hosts: build identity plus the
 * hosting boundary (headers and SPA rewrites from vercel.base.json).
 *
 *   node scripts/verify-hosts.mjs --expect-commit <sha> \
 *     --host https://research-quest-wine.vercel.app --host https://rq.arudchayan.com \
 *     --route /topics/topic-ai-agents [--json receipt.json]
 *
 * Exit 0 when every check passed, 1 on any failure, 2 on bad usage. Human-run
 * against real hosts (nothing in CI reaches them).
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { formatHostReport, verifyHosts } from "./lib/host-verify.mjs";

const args = process.argv.slice(2);
const values = (flag) => args.flatMap((a, i) => (a === flag && args[i + 1] ? [args[i + 1]] : []));
const hosts = values("--host");
const [expectCommit] = values("--expect-commit");
const [jsonOut] = values("--json");
const routes = values("--route");
const config = args.includes("--no-hosting")
  ? undefined
  : JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "vercel.base.json"), "utf8"));

if (hosts.length === 0) {
  console.error("usage: verify-hosts.mjs --host <url> [--host <url>] [--expect-commit <sha>] [--route /deep/link]... [--no-hosting] [--json file]");
  process.exit(2);
}
try {
  const report = await verifyHosts(hosts, { expectCommit, config, routes: routes.length ? routes : undefined });
  console.log(formatHostReport(report));
  if (jsonOut) writeFileSync(jsonOut, `${JSON.stringify(report, null, 2)}\n`);
  process.exit(report.status === "fail" ? 1 : 0);
} catch (error) {
  console.error(`verify-hosts FAILED: ${error.message}`);
  process.exit(2);
}
