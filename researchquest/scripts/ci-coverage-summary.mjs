import { appendFileSync, existsSync, readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const floors = JSON.parse(readFileSync(new URL("coverage-floors.json", root), "utf8"));
const report = new URL("coverage/coverage-summary.json", root);
const lines = ["### Vitest coverage", ""];

if (existsSync(report)) {
  const { total } = JSON.parse(readFileSync(report, "utf8"));
  lines.push("| Metric | Actual | Minimum |", "| --- | ---: | ---: |");
  for (const [metric, floor] of Object.entries(floors)) {
    const value = total?.[metric]?.pct;
    const actual = typeof value === "number" ? `${value}%` : "Not reported";
    lines.push(`| ${metric} | ${actual} | ${floor}% |`);
  }
} else {
  lines.push("No coverage report was produced. See the Vitest step for details.");
}

const summary = `${lines.join("\n")}\n`;
if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
} else {
  process.stdout.write(summary);
}
