#!/usr/bin/env node
/**
 * Bundle budgets, in gzipped bytes of the production build.
 *
 * - entry: what the sign-in screen downloads, which is the entry script and
 *   everything it imports statically. Measured 154,611.
 * - total: every script the app can load. Measured 767,972.
 *
 * Lower a number when the build gets smaller. Raising one needs a measured reason.
 *
 * Run: `pnpm run build && pnpm run check:bundle-budget`
 * Exits 1 when a budget is exceeded or there is no build to measure.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";

const BUDGET = { entry: 158_000, total: 770_000 };

const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "dist");
const fail = (reason) => {
  console.error(`bundle-budget gate FAILED: ${reason}`);
  process.exit(1);
};
const kb = (bytes) => `${(bytes / 1024).toFixed(1)} KB gz`;

let html;
let scripts;
try {
  html = readFileSync(path.join(dist, "index.html"), "utf8");
  scripts = new Map(readdirSync(path.join(dist, "assets"))
    .filter((file) => file.endsWith(".js"))
    .map((file) => {
      const code = readFileSync(path.join(dist, "assets", file));
      return [file, { code: code.toString("utf8"), size: gzipSync(code).length }];
    }));
} catch {
  fail(`${dist} is missing or incomplete. Run "pnpm run build" first.`);
}

/** A script and all it imports statically. */
function closure(file, found = new Set()) {
  if (!scripts.has(file) || found.has(file)) return found;
  found.add(file);
  for (const [, next] of scripts.get(file).code.matchAll(/(?:\bfrom|\bimport)\s*["']\.\/([^"']+\.js)["']/g)) closure(next, found);
  return found;
}

const entryFile = html.match(/<script type="module"[^>]*\ssrc="\/assets\/([^"]+)"/)?.[1];
if (!entryFile) fail("index.html names no entry script.");

const size = (files) => [...files].reduce((sum, file) => sum + scripts.get(file).size, 0);
const measured = { entry: size(closure(entryFile)), total: size(scripts.keys()) };

for (const [file, { size: bytes }] of [...scripts].sort(([, a], [, b]) => b.size - a.size).slice(0, 5)) {
  console.log(`  top chunk: ${file} ${kb(bytes)}`);
}
for (const [name, limit] of Object.entries(BUDGET)) {
  console.log(`bundle ${name}: ${kb(measured[name])} (${measured[name]} B of ${limit} B)`);
}

const over = Object.keys(BUDGET).filter((name) => measured[name] > BUDGET[name]);
if (over.length > 0) fail(`${over.join(" and ")} over budget. Load it on demand or take something out.`);
console.log(`bundle-budget gate OK: ${scripts.size} scripts within both budgets.`);
