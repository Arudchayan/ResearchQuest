#!/usr/bin/env node
/**
 * Design-token gate. Tailwind generates nothing for a class it does not know,
 * so a misspelt or retired token fails silently on screen. Two rules:
 *
 *  1. Colours come from the tokens in src/index.css. Tailwind's own palette
 *     and retired token names fail everywhere.
 *  2. Styling the design does not have (uppercase labels, letter-spacing,
 *     control shadows) fails too, except in the files listed in
 *     design-tokens.pending.txt, which predate DESIGN.md. The list may only
 *     shrink: an entry with nothing left to fix also fails.
 *
 * Run: `pnpm run check:design-tokens` (from researchquest/)
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(here, "..");
const pendingFile = path.join(here, "design-tokens.pending.txt");

const PALETTE = "slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose";
const RETIRED = "accent|gold|coral|violet|blue|purple|info|bg-layer-3|primary-(?:100|200|300|400|700|800|900)|(?:success|warning|purple|destructive)-foreground|(?:success|warning)-hover";
const COLOUR = new RegExp(
  `(?<![\\w-])(?:bg|text|border(?:-[trblxy])?|ring|outline|fill|stroke|from|via|to|divide|decoration|accent|caret)-(?:(?:${PALETTE})-\\d{2,3}|black|white|(?:${RETIRED})(?:-(?:soft|strong|bg|contrast))?)(?![\\w-])`,
);
const CHROME = /(?<![\w-])(?:uppercase|tracking-[a-z]+|shadow-(?:sm|xs|lift|card|hover)|animate-fade-slide-in|prose-sm)(?![\w-])/;

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      walk(full, out);
    } else if (name.endsWith(".tsx") || name.endsWith(".ts")) out.push(full);
  }
  return out;
}

const pending = new Set(
  existsSync(pendingFile)
    ? readFileSync(pendingFile, "utf8").split("\n").map((line) => line.trim()).filter((line) => line && !line.startsWith("#"))
    : [],
);
const failures = [];
const stillPending = new Set();

for (const full of walk(path.join(appDir, "src", "components"))) {
  const file = path.relative(appDir, full).replace(/\\/g, "/");
  readFileSync(full, "utf8").split("\n").forEach((line, index) => {
    const colour = COLOUR.exec(line)?.[0];
    if (colour) failures.push(`${file}:${index + 1}: ${colour} is not a colour token`);
    const chrome = CHROME.exec(line)?.[0];
    if (!chrome) return;
    if (pending.has(file)) stillPending.add(file);
    else failures.push(`${file}:${index + 1}: ${chrome} is not part of the design`);
  });
}
for (const file of pending) {
  if (!stillPending.has(file)) failures.push(`${file} is clean: remove it from design-tokens.pending.txt`);
}

if (failures.length > 0) {
  console.error(`design-token gate FAILED (${failures.length}):\n${failures.map((line) => `  - ${line}`).join("\n")}\nSee DESIGN.md for the tokens and what each is for.`);
  process.exit(1);
}
console.log(`design-token gate OK (${pending.size} files still pending migration).`);
