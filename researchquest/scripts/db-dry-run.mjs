#!/usr/bin/env node
/**
 * Run the optional Supabase migration dry run and record a distinct result.
 *
 *   node scripts/db-dry-run.mjs [--receipt release-receipt.json] [--target staging]
 *
 * With no SUPABASE_ACCESS_TOKEN the result is "skipped" and is surfaced as a
 * workflow warning and in the job summary. The result is merged into the
 * release receipt as `databaseVerification`. Exit 1 only when a real dry run
 * fails. --target is a free label; the script cannot tell which project the
 * token points at.
 */
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { summaryLine, verifyDatabase } from "./lib/db-verification.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..", "..");
const args = process.argv.slice(2);
const arg = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);

const revision = process.env.GITHUB_SHA ?? spawnSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).stdout.trim();
const result = verifyDatabase({
  env: process.env,
  repoRoot,
  revision,
  target: arg("--target") ?? "linked-project",
  run: (cmd, cmdArgs) => spawnSync(cmd, cmdArgs, { cwd: path.join(repoRoot, "researchquest"), stdio: "inherit" }),
});

console.log(summaryLine(result).replaceAll("**", ""));
if (result.status === "skipped") console.log(`::warning title=Database verification skipped::${result.reason}`);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summaryLine(result)}\n`);

const receiptPath = arg("--receipt");
if (receiptPath) {
  const receipt = existsSync(receiptPath) ? JSON.parse(readFileSync(receiptPath, "utf8")) : {};
  writeFileSync(receiptPath, `${JSON.stringify({ ...receipt, databaseVerification: result }, null, 2)}\n`);
}
process.exit(result.status === "failed" ? 1 : 0);
