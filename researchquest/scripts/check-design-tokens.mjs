#!/usr/bin/env node
/**
 * Design-token gate. Tailwind generates nothing for a class it does not know,
 * so a misspelt or retired token fails silently on screen. Two rules, over all
 * of src except its tests:
 *
 *  1. Colours, text sizes, shadows and radii come from the tokens in
 *     src/index.css: no unknown name, no arbitrary value, no hex colour, and
 *     no `dark:` (a token already knows both themes).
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

const UTILITY = "bg|text|border(?:-[trblxyse])?|ring|outline|fill|stroke|from|via|to|divide|decoration|accent|caret|shadow";
/** `bg-bg-surface`, `text-small`, `border-l-primary-500/40`: the part after the utility names a token. */
const NAMED = new RegExp(`(?<![\\w-/.])(${UTILITY.replace("from|via|to|", "")})-([a-z][\\w-]*)(?:\\/\\d+)?(?![\\w-])`, "g");
/** Values the utilities take that are not tokens. */
const KEYWORDS = {
  bg: /^(?:transparent|current|none|fixed|local|scroll|cover|contain|center|repeat|no-repeat|clip-\w+)$/,
  text: /^(?:left|right|center|start|end|justify|wrap|nowrap|balance|pretty|ellipsis|clip|inherit|current|transparent)$/,
  border: /^(?:[trblxyse]|\d+|[trblxyse]-\d+|solid|dashed|dotted|double|hidden|none|transparent|current|collapse|separate)$/,
  fill: /^(?:none|current)$/,
  stroke: /^(?:none|current)$/,
  ring: /^(?:inset|transparent|current)$/,
  outline: /^(?:none|hidden|solid|dashed|dotted|transparent|current|offset-\d+)$/,
  divide: /^(?:[xy]|[xy]-\d+|solid|dashed|transparent)$/,
  decoration: /^(?:solid|dotted|dashed|wavy|auto|from-font|transparent|current|\d+)$/,
  shadow: /^none$/,
};
/** System colours are the only arbitrary ones: forced-colours mode has no tokens. */
const ARBITRARY = new RegExp(`(?<![\\w-])(?:${UTILITY})-\\[(?!Highlight\\]|HighlightText\\]|length:)(?:#|rgb|hsl|oklch|oklab|lab|lch|color|[a-z]+\\]|[\\d.]+(?:px|r?em|pt|%)?\\])[^\\s"'\`]*`, "i");
const RADIUS = /(?<![\w-])rounded(?:-[trblse]{1,2})?-(?:xs|[2-9]xl|\[[^\]]*\])(?![\w-])/;
const THEMED = /(?<![\w-])dark:[\w[-]+/;
const HEX = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b/i;
const CHROME = /(?<![\w-])(?:uppercase|tracking-[a-z]+|shadow-(?:sm|xs|lift|card|hover)|animate-fade-slide-in|prose-sm)(?![\w-])/;

/** Written without the tokens on purpose: a drawing that never changes, and a page printed without our stylesheet. */
const WITHOUT_TOKENS = new Set(["src/components/ui/Mark.tsx", "src/components/editor/hooks/useEditorActions.ts"]);

/** The names src/index.css defines, by the utilities that can use them. */
export function readTokens(css) {
  const names = (kind) => new Set([...css.matchAll(new RegExp(`--${kind}-([a-z][\\w-]*?)(?:--[\\w-]+)?:`, "g"))].map((match) => match[1]));
  return { color: names("color"), text: names("text"), shadow: names("shadow") };
}

const isComment = (line, at) => /^\s*(?:\*|\/\*)/.test(line) || /(?:^|\s)\/\/\s/.test(line.slice(0, at));

/** What is wrong with one line: `token` always fails, `chrome` only outside the pending list. */
export function checkLine(line, tokens, { withoutTokens = false } = {}) {
  const chrome = CHROME.exec(line)?.[0] ?? null;
  if (withoutTokens) return { token: [], chrome };
  const token = [];
  for (const [whole, utility, name] of line.matchAll(NAMED)) {
    const kind = utility.split("-")[0];
    const known = kind === "shadow" ? tokens.shadow : tokens.color;
    if (known.has(name) || (kind === "text" && tokens.text.has(name)) || KEYWORDS[kind]?.test(name)) continue;
    if (!CHROME.test(whole) && !isComment(line, line.indexOf(whole))) token.push(`${whole} is not a token`);
  }
  const arbitrary = ARBITRARY.exec(line)?.[0] ?? RADIUS.exec(line)?.[0];
  if (arbitrary) token.push(`${arbitrary} is not on the scale`);
  const themed = THEMED.exec(line)?.[0];
  if (themed) token.push(`${themed} sets one theme only: tokens know both`);
  const hex = HEX.exec(line);
  if (hex && !/^#\d{3,4}$/.test(hex[0]) && !isComment(line, hex.index)) token.push(`${hex[0]} is not a colour token`);
  return { token, chrome };
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      if (path.relative(appDir, full).replace(/\\/g, "/") !== "src/test") walk(full, out);
    } else if (/(?<!\.test|\.d)\.tsx?$/.test(name)) out.push(full);
  }
  return out;
}

function main() {
  const tokens = readTokens(readFileSync(path.join(appDir, "src", "index.css"), "utf8"));
  const pending = new Set(
    existsSync(pendingFile)
      ? readFileSync(pendingFile, "utf8").split("\n").map((line) => line.trim()).filter((line) => line && !line.startsWith("#"))
      : [],
  );
  const failures = [];
  const stillPending = new Set();

  for (const full of walk(path.join(appDir, "src"))) {
    const file = path.relative(appDir, full).replace(/\\/g, "/");
    readFileSync(full, "utf8").split("\n").forEach((line, index) => {
      const { token, chrome } = checkLine(line, tokens, { withoutTokens: WITHOUT_TOKENS.has(file) });
      for (const problem of token) failures.push(`${file}:${index + 1}: ${problem}`);
      // Outside the components, "uppercase" is a word more often than a class.
      if (!chrome || !(file.startsWith("src/components/") || file.endsWith(".tsx"))) return;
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
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
