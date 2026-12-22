#!/usr/bin/env node
/**
 * Read-only Edge function settings receipt (blocks promotion on mismatch).
 *
 *   node scripts/check-function-settings.mjs --actual deployed.json
 *   node scripts/check-function-settings.mjs --url https://api.supabase.com/v1/projects/<ref>/functions
 *
 * --url uses an optional SUPABASE_ACCESS_TOKEN from the environment for a GET
 * only. Exit 0 when every function matches supabase/config.toml, 1 otherwise.
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { compareFunctionSettings, fetchDeployed, formatFunctionReport, parseFunctionContract } from "./lib/function-settings.mjs";

const args = process.argv.slice(2);
const arg = (name) => args[args.indexOf(name) + 1] && args.includes(name) ? args[args.indexOf(name) + 1] : undefined;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

try {
  const contract = parseFunctionContract(readFileSync(arg("--config") ?? path.join(root, "supabase", "config.toml"), "utf8"));
  const file = arg("--actual");
  const url = arg("--url");
  if (!file && !url) {
    console.error("usage: check-function-settings.mjs (--actual file.json | --url <https url>) [--config file] [--json out]");
    process.exit(2);
  }
  const deployed = file ? JSON.parse(readFileSync(file, "utf8")) : await fetchDeployed(url, { token: process.env.SUPABASE_ACCESS_TOKEN });
  const report = compareFunctionSettings(contract, deployed);
  console.log(formatFunctionReport(report));
  if (arg("--json")) writeFileSync(arg("--json"), `${JSON.stringify(report, null, 2)}\n`);
  process.exit(report.status === "pass" ? 0 : 1);
} catch (error) {
  console.error(`function settings check FAILED: ${error.message}`);
  process.exit(2);
}
