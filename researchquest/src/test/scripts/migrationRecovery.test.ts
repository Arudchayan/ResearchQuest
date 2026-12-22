/**
 * Rollback / forward-only receipt (#1066).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  RECOVERY_LEDGER_PATH,
  buildRecoveryReceipt,
  formatRecoveryReceipt,
  loadRecoveryReceipt,
} from "../../../scripts/lib/migration-recovery.mjs";
import { repoMigrationFiles } from "../../../scripts/lib/scratch-pg.mjs";

const never = () => "-- plain migration";

describe("migration recovery receipt", () => {
  it("passes for the committed ledger and every linked artifact exists", () => {
    const receipt = loadRecoveryReceipt({ strict: true });
    expect(receipt.problems).toEqual([]);
    expect(receipt.ok).toBe(true);
    const reversible = receipt.rows.filter((r) => r.decision === "reversible");
    expect(reversible.map((r) => r.file)).toContain("1765900010_task_subtasks.sql");
  });

  it("covers every migration at or above requiredFrom", () => {
    const ledger = JSON.parse(readFileSync(RECOVERY_LEDGER_PATH, "utf8"));
    const covered = Object.keys(ledger.migrations);
    const required = repoMigrationFiles().filter((f) => Number(f.split("_")[0]) >= ledger.requiredFrom);
    expect(required.length).toBeGreaterThan(0);
    expect(required.filter((f) => !covered.includes(f))).toEqual([]);
  });

  it("fails an unlinked reversible migration", () => {
    const ledger = {
      requiredFrom: 1,
      migrations: { "10_a.sql": { decision: "reversible", rollback: "docs/sql/missing-rollback.sql" } },
    };
    const receipt = buildRecoveryReceipt({ files: ["10_a.sql"], ledger, readMigration: never });
    expect(receipt.ok).toBe(false);
    expect(receipt.problems[0]).toMatch(/rollback artifact docs\/sql\/missing-rollback\.sql is not in the repository/);
    expect(formatRecoveryReceipt(receipt)).toContain("recovery receipt FAILED");
  });

  it("fails a migration that declares a rollback but has no entry, even without --strict", () => {
    const receipt = buildRecoveryReceipt({
      files: ["10_a.sql"],
      ledger: { requiredFrom: 1, migrations: {} },
      readMigration: () => "-- Rollback: see docs/sql/x.sql\nSELECT 1;",
    });
    expect(receipt.ok).toBe(false);
    expect(receipt.problems[0]).toMatch(/declares a rollback that is not linked/);
  });

  it("warns for an unrecorded plain migration, and fails it with --strict", () => {
    const input = { files: ["10_a.sql"], ledger: { requiredFrom: 1, migrations: {} }, readMigration: never };
    const loose = buildRecoveryReceipt(input);
    expect(loose.ok).toBe(true);
    expect(loose.warnings).toHaveLength(1);
    expect(buildRecoveryReceipt({ ...input, strict: true }).ok).toBe(false);
  });

  it("requires a forward-only migration to name its supported recovery", () => {
    const ledger = { requiredFrom: 1, migrations: { "10_a.sql": { decision: "forward-only", recovery: "" } } };
    const receipt = buildRecoveryReceipt({ files: ["10_a.sql"], ledger, readMigration: never });
    expect(receipt.ok).toBe(false);
    expect(receipt.problems[0]).toMatch(/supported recovery is not named/);
  });

  it("rejects ledger entries for migrations that do not exist", () => {
    const ledger = { requiredFrom: 1, migrations: { "99_gone.sql": { decision: "forward-only", recovery: "Restore the project backup." } } };
    const receipt = buildRecoveryReceipt({ files: [], ledger, readMigration: never });
    expect(receipt.problems[0]).toMatch(/no migration file/);
  });

  it("ignores migrations older than requiredFrom", () => {
    const receipt = buildRecoveryReceipt({
      files: ["10_a.sql"],
      ledger: { requiredFrom: 100, migrations: {} },
      strict: true,
      readMigration: never,
    });
    expect(receipt.ok).toBe(true);
    expect(receipt.rows).toEqual([]);
  });
});
