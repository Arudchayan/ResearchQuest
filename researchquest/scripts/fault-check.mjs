/**
 * Would the tests notice? Each fault below is a small, realistic bug. It is
 * applied to a temporary copy of the app (never the working tree) and the
 * related tests are run against it; a fault no test fails for is "missed".
 *
 *   pnpm run test:faults                 all faults
 *   pnpm run test:faults todaykey-utc    only the named ones
 *
 * A fault is { name, file, find, replace, tests }. `find` must occur exactly
 * once in `file`; `tests` is a pattern matched against test file contents and
 * names. When code moves, update the entry here: a stale target fails the run.
 */
import { spawnSync } from "node:child_process";
import {
  cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const crud = "src/hooks/useEntityCrud.ts";
const crudTests = /useEntityCrud|hooks\/useNotes|hooks\/usePapers|hooks\/useIdeas|hooks\/useTasks/;

const FAULTS = [
  { name: "delete-no-owner-filter", file: crud, tests: crudTests,
    find: `.delete()\n        .eq("id", id)\n        .eq("user_id", cfg.userId);`,
    replace: `.delete()\n        .eq("id", id);` },
  { name: "update-no-owner-filter", file: crud, tests: crudTests,
    find: `.update(payload as T)\n        .eq("id", id)\n        .eq("user_id", cfg.userId);`,
    replace: `.update(payload as T)\n        .eq("id", id);` },
  { name: "delete-no-rollback", file: crud, tests: crudTests,
    find: "applySort(dedupeById([deleted, ...currentItems()])),",
    replace: "applySort(currentItems())," },
  { name: "update-no-rollback", file: crud, tests: crudTests,
    find: "reconcile(!error, !error", replace: "reconcile(true, !error" },
  { name: "create-duplicates-row", file: crud, tests: crudTests,
    find: "applySort(dedupeById([result.data, ...currentItems()]))",
    replace: "applySort([result.data, ...currentItems()])" },
  { name: "checklist-overwrites-newer", file: "src/hooks/useTasks.ts",
    tests: /useTasks|TaskManager|taskSubtasks/,
    find: `: query.eq("updated_at", original.updated_at))`, replace: ": query)" },
  { name: "realtime-all-users", file: "src/hooks/useTasks.ts", tests: /useTasks|useDataSync/,
    find: `table: "tasks",\n        filter: \`user_id=eq.\${userId}\`,`, replace: `table: "tasks",` },
  { name: "paper-default-status", file: "src/hooks/usePapers.ts",
    tests: /hooks\/usePapers|AddPaperView|useBibTeXImport/,
    find: `paperData.status || "To Read"`, replace: `paperData.status || "Reading"` },
  { name: "signout-leaves-cache", file: "src/lib/signOut.ts", tests: /signOut|accountLifecycle|AppShell/,
    find: "await clearAccountListCache", replace: "void clearAccountListCache" },
  { name: "signout-ignores-error", file: "src/lib/signOut.ts", tests: /signOut|accountLifecycle|AppShell/,
    find: "if (error || !userId) return;", replace: "if (!userId) return;" },
  { name: "apa-separator", file: "src/utils/citation.ts",
    tests: /utils\/citation|CitationDialog|CitationPicker|paperBibliography|authorName/,
    find: '.join(", ")}, & ${', replace: '.join(", ")} & ${' },
  { name: "chicago-separator", file: "src/utils/citation.ts",
    tests: /utils\/citation|CitationDialog|CitationPicker|paperBibliography|utils\/export/,
    find: `.map(displayAuthor).join(", and ")`, replace: `.map(displayAuthor).join(" and ")` },
  { name: "due-soon-off-by-one", file: "src/utils/dueSoon.ts", tests: /dueSoon|DashboardToday|DashboardRouting/,
    find: "key > end", replace: "key >= end" },
  { name: "overdue-off-by-one", file: "src/utils/time.ts",
    tests: /utils\/time|isOverdue|TaskCard|TaskManager|Dashboard|dueDate/,
    find: "todayKey(parsed) < todayKey(now)", replace: "todayKey(parsed) <= todayKey(now)" },
  { name: "today-in-utc", file: "src/utils/time.ts", tests: /utils\/time|dueSoon|dueDate/,
    find: "return `${year}-${month}-${day}`;", replace: "return now.toISOString().slice(0, 10);" },
];

const occurrences = (text, part) => text.split(part).length - 1;

const testFiles = readdirSync(path.join(app, "src"), { recursive: true })
  .map((file) => `src/${file.split(path.sep).join("/")}`)
  .filter((file) => /\.test\.tsx?$/.test(file) && !file.endsWith("viteProductionBuild.test.ts"))
  .map((file) => ({ file, text: `${file}\n${readFileSync(path.join(app, file), "utf8")}` }));

/** Entries that no longer match the code, and the test files for the rest. */
function plan(faults) {
  const stale = [];
  const planned = faults.map((fault) => {
    const source = existsSync(path.join(app, fault.file)) ? readFileSync(path.join(app, fault.file), "utf8") : "";
    const found = occurrences(source, fault.find);
    if (found !== 1) stale.push(`${fault.name}: expected its target once in ${fault.file}, found ${found}`);
    const tests = testFiles.filter(({ text }) => fault.tests.test(text)).map(({ file }) => file);
    if (!tests.length) stale.push(`${fault.name}: no test file matches ${fault.tests}`);
    return { ...fault, source, tests };
  });
  return { stale, planned };
}

function copyApp() {
  const root = mkdtempSync(path.join(tmpdir(), "rq-faults-"));
  const skip = new Set(["node_modules", "dist", "coverage", "test-results", "playwright-report", ".git"]);
  // Some tests read files beside the app, so copy its siblings too.
  for (const name of [path.basename(app), "supabase", "docs", ".github"]) {
    const from = path.join(app, "..", name);
    if (existsSync(from)) cpSync(from, path.join(root, name), { recursive: true, filter: (file) => !skip.has(path.basename(file)) });
  }
  const copy = path.join(root, path.basename(app));
  symlinkSync(path.join(app, "node_modules"), path.join(copy, "node_modules"), "junction");
  return { root, copy };
}

/** The failing tests, or an error when the run produced no verdict. */
function runTests(copy, tests) {
  const report = path.join(copy, "fault-report.json");
  rmSync(report, { force: true });
  const run = spawnSync(process.execPath, [
    path.join(app, "node_modules", "vitest", "vitest.mjs"), "run",
    "--reporter=json", `--outputFile=${report}`, "--testTimeout=60000", ...tests,
  ], { cwd: copy, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 900_000 });
  if (!existsSync(report)) return { error: run.stderr || run.stdout || "vitest did not finish" };
  const result = JSON.parse(readFileSync(report, "utf8"));
  const failed = result.testResults.flatMap((file) => file.assertionResults
    .filter((test) => test.status === "failed")
    .map((test) => ({ name: test.fullName, file: path.relative(realpathSync(copy), file.name) })));
  // A file that cannot load fails the run without failing any test.
  return run.status === 0 || failed.length ? { failed } : { error: run.stderr || result.testResults.find((file) => file.message)?.message };
}

function main(names) {
  const unknown = names.filter((name) => !FAULTS.some((fault) => fault.name === name));
  if (unknown.length) throw new Error(`Unknown fault: ${unknown.join(", ")}`);
  const { stale, planned } = plan(names.length ? FAULTS.filter((fault) => names.includes(fault.name)) : FAULTS);
  if (stale.length) {
    console.error(`Update scripts/fault-check.mjs:\n${stale.join("\n")}`);
    return 1;
  }

  const { root, copy } = copyApp();
  try {
    // A test that already fails would "catch" every fault, so it cannot count.
    const clean = runTests(copy, [...new Set(planned.flatMap((fault) => fault.tests))]);
    if (clean.error) {
      console.error(`The selected tests did not run without a fault: ${clean.error}`);
      return 1;
    }
    const broken = new Set(clean.failed.map((test) => test.name));
    for (const name of broken) console.warn(`ignoring a test that fails without any fault: ${name}`);

    let caught = 0;
    for (const fault of planned) {
      const target = path.join(copy, fault.file);
      writeFileSync(target, fault.source.replace(fault.find, () => fault.replace));
      const { failed, error } = runTests(copy, fault.tests);
      let suspects = failed?.filter((test) => !broken.has(test.name)) ?? [];
      // A test that fails once by chance, on a busy machine, must not count.
      if (suspects.length) {
        const again = new Set(runTests(copy, [...new Set(suspects.map((test) => test.file))]).failed?.map((test) => test.name));
        suspects = suspects.filter((test) => again.has(test.name));
      }
      writeFileSync(target, fault.source);
      const by = suspects[0]?.name;
      if (by) caught += 1;
      console.log(error ? `ERROR   ${fault.name}: ${error}` : by ? `caught  ${fault.name} (${by})` : `MISSED  ${fault.name}`);
    }
    console.log(`\n${caught} of ${planned.length} faults caught.`);
    return caught === planned.length ? 0 : 1;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

process.exitCode = main(process.argv.slice(2));
