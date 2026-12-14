import { appendFileSync, readdirSync, readFileSync } from "node:fs";

const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const assertions = read("lighthouserc.json").ci.assert.assertions;
const directory = ".lighthouseci";
const files = readdirSync(directory).filter((file) => /^lhr-.*\.json$/.test(file));
const reports = files.map((file) => read(`${directory}/${file}`));
const rows = Object.entries(assertions).map(([audit, [, limits]]) => {
  const score = Object.hasOwn(limits, "minScore");
  const values = reports.map((report) => audit.startsWith("categories:")
    ? report.categories?.[audit.slice("categories:".length)]?.score
    : report.audits?.[audit]?.numericValue);
  const budget = score ? limits.minScore : limits.maxNumericValue;
  if (values.length !== 3 || !values.every(Number.isFinite)) {
    return `| ${audit} | unavailable | ${budget} | incomplete |`;
  }
  const median = values.sort((a, b) => a - b)[1];
  const result = (score ? median >= budget : median <= budget) ? "pass" : "fail";
  return `| ${audit} | ${Number(median.toFixed(3))} | ${score ? "≥" : "≤"} ${budget} | ${result} |`;
});
const summary = [
  "### ResearchQuest Lighthouse (mobile median)",
  "",
  "| Metric | Measured | Budget | Result |",
  "| --- | ---: | ---: | --- |",
  ...rows,
  "",
].join("\n");
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + "\n");
