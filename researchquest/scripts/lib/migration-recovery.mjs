/**
 * Release-preparation receipt linking every migration to its rollback artifact
 * or its forward-only recovery (#1066). Pure over file contents.
 *
 * Rules (for migrations whose version >= requiredFrom):
 *  - each migration must have an entry in supabase/MIGRATION_RECOVERY.json.
 *    In `strict` (release preparation) a missing entry fails; otherwise it is a
 *    warning so unrelated PRs are not blocked, EXCEPT when the migration itself
 *    declares a rollback (`-- Rollback:` comment): that is an unlinked
 *    reversible migration and always fails;
 *  - "reversible" must link a rollback artifact that exists in the repository;
 *  - "forward-only" must name the supported recovery (non-trivial sentence);
 *  - entries must refer to a migration file that exists.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileVersion } from "./migration-history.mjs";
import { REPO_ROOT, repoMigrationFiles } from "./scratch-pg.mjs";

export const RECOVERY_LEDGER_PATH = path.join(REPO_ROOT, "supabase", "MIGRATION_RECOVERY.json");

/**
 * @param {{ files: string[]; ledger: any; repoRoot?: string; exists?: (p: string) => boolean }} input
 */
export function buildRecoveryReceipt({
  files,
  ledger,
  repoRoot = REPO_ROOT,
  exists = existsSync,
  strict = false,
  readMigration = (f) => readFileSync(path.join(REPO_ROOT, "supabase", "migrations", f), "utf8"),
}) {
  const requiredFrom = Number(ledger.requiredFrom ?? 0);
  const entries = ledger.migrations ?? {};
  const rows = [];
  const problems = [];
  const warnings = [];
  for (const file of [...files].sort()) {
    if ((fileVersion(file) ?? 0) < requiredFrom) continue;
    const entry = entries[file];
    if (!entry) {
      const declaresRollback = /^\s*--\s*rollback\b/im.test(readMigration(file));
      const msg = `${file}: no rollback/forward-only decision in MIGRATION_RECOVERY.json`;
      if (strict || declaresRollback) {
        rows.push({ file, decision: "missing", detail: declaresRollback ? "declares a rollback but is not linked" : "", ok: false });
        problems.push(declaresRollback ? `${msg} (the migration declares a rollback that is not linked)` : msg);
      } else {
        rows.push({ file, decision: "unrecorded", detail: "warning (fails with --strict)", ok: true });
        warnings.push(msg);
      }
      continue;
    }
    if (entry.decision === "reversible") {
      const artifact = typeof entry.rollback === "string" ? entry.rollback : "";
      const present = artifact !== "" && exists(path.join(repoRoot, artifact));
      rows.push({ file, decision: "reversible", detail: artifact, ok: present });
      if (!present) problems.push(`${file}: reversible but rollback artifact ${artifact || "(none)"} is not in the repository`);
    } else if (entry.decision === "forward-only") {
      const recovery = typeof entry.recovery === "string" ? entry.recovery.trim() : "";
      const ok = recovery.length >= 20;
      rows.push({ file, decision: "forward-only", detail: recovery, ok });
      if (!ok) problems.push(`${file}: forward-only but the supported recovery is not named`);
    } else {
      rows.push({ file, decision: String(entry.decision), detail: "", ok: false });
      problems.push(`${file}: decision must be "reversible" or "forward-only"`);
    }
  }
  for (const file of Object.keys(entries)) {
    if (!files.includes(file)) problems.push(`${file}: ledger entry has no migration file`);
  }
  return { requiredFrom, rows, problems, warnings, ok: problems.length === 0 };
}

export function formatRecoveryReceipt(receipt) {
  const lines = [`Migration recovery receipt (migrations >= ${receipt.requiredFrom})`];
  for (const r of receipt.rows) {
    lines.push(`  ${r.ok ? "ok  " : "FAIL"} ${r.file} [${r.decision}] ${r.detail}`.trimEnd());
  }
  for (const w of receipt.warnings ?? []) lines.push(`  warning: ${w}`);
  for (const p of receipt.problems) lines.push(`  problem: ${p}`);
  lines.push(receipt.ok ? "recovery receipt OK" : `recovery receipt FAILED (${receipt.problems.length} problem(s))`);
  return lines.join("\n");
}

export function loadRecoveryReceipt(opts = {}) {
  const ledger = JSON.parse(readFileSync(RECOVERY_LEDGER_PATH, "utf8"));
  return buildRecoveryReceipt({ files: repoMigrationFiles(), ledger, strict: opts.strict });
}
