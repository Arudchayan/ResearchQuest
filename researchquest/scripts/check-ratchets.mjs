/**
 * Strict type errors and lint warnings may only fall.
 *
 * Compares both counts with ratchet-baseline.json and fails when either differs:
 * higher means new debt, lower means the baseline should record the gain.
 * `pnpm run check:ratchets --update` rewrites the baseline with lower counts
 * only; raising one is a hand edit a reviewer can see.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function strictErrors() {
  const tsc = createRequire(path.join(root, "package.json")).resolve("typescript/bin/tsc");
  const run = spawnSync(process.execPath, [tsc, "-p", "tsconfig.strict.json", "--noEmit", "--pretty", "false"], {
    cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024,
  });
  const count = (run.stdout.match(/error TS\d+/g) ?? []).length;
  // A crash or bad config must not read as "no errors".
  if (run.status !== 0 && count === 0) throw new Error(`tsc failed:\n${run.stdout}${run.stderr}`);
  return count;
}

async function lintWarnings() {
  const { ESLint } = await import("eslint");
  const results = await new ESLint({ cwd: root }).lintFiles(["."]);
  return results.reduce((total, file) => total + file.warningCount, 0);
}

/** Exit code and messages for the measured counts against the recorded ones. */
export function judge(measured, baseline, update) {
  const lines = [];
  let code = 0;
  const next = { ...baseline };
  for (const [name, value] of Object.entries(measured)) {
    const limit = baseline[name];
    if (typeof limit !== "number") {
      lines.push(`${name}: no recorded baseline`);
      code = 1;
    } else if (value > limit) {
      lines.push(`${name}: ${value}, up from ${limit}. Fix the new ones.`);
      code = 1;
    } else if (value < limit) {
      next[name] = value;
      lines.push(update
        ? `${name}: ${limit} -> ${value}`
        : `${name}: ${value}, down from ${limit}. Record it: pnpm run check:ratchets --update`);
      if (!update) code = 1;
    } else {
      lines.push(`${name}: ${value}`);
    }
  }
  return { code, lines, next };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = path.join(root, "ratchet-baseline.json");
  const baseline = JSON.parse(readFileSync(file, "utf8"));
  const update = process.argv.includes("--update");
  const measured = { strictErrors: strictErrors(), lintWarnings: await lintWarnings() };
  const { code, lines, next } = judge(measured, baseline, update);
  console.log(lines.join("\n"));
  if (update) writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`);
  process.exitCode = code;
}
