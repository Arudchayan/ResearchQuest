/**
 * Migration history map parsing, replay orders and the read-only ledger
 * proposal (#931 ordering inputs, #1069).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  HISTORY_MAP_PATH,
  buildOrders,
  parseHistoryMap,
  parseLiveDump,
} from "../../../scripts/lib/migration-history.mjs";
import { formatLedgerProposal, proposeLedger } from "../../../scripts/lib/migration-ledger.mjs";
import { repoMigrationFiles } from "../../../scripts/lib/scratch-pg.mjs";

const mapText = readFileSync(HISTORY_MAP_PATH, "utf8");
const map = parseHistoryMap(mapText);
const snapshot = parseLiveDump(
  mapText.slice(mapText.indexOf("```\nversion"), mapText.lastIndexOf("```")).replace(/^```\n/, ""),
);

describe("MIGRATION_HISTORY_MAP.md parsing", () => {
  it("reads every repo row, applied and superseded", () => {
    expect(map.rows.length).toBeGreaterThanOrEqual(32);
    const superseded = map.rows.filter((r) => !r.applied).map((r) => r.file);
    expect(superseded).toContain("1764800000_security_perf_hardening.sql");
    const twice = map.rows.find((r) => r.file.startsWith("1765100000"));
    expect(twice?.liveVersions).toEqual(["20260923192519", "20260923192556"]);
    expect(map.liveOnly.map((l) => l.name)).toContain("create_base_schema");
  });

  it("derives the recorded live order, which is not filename order", () => {
    const orders = buildOrders(repoMigrationFiles(), map.rows, { from: 1765500000 });
    expect(orders.repo.slice(0, 3)).toEqual([
      "1765500000_save_idea_with_links_invoker.sql",
      "1765600000_atlas_rls_consolidation.sql",
      "1765700000_reconcile_unapplied_master_delta.sql",
    ]);
    expect(orders.live.slice(0, 3)).toEqual([
      "1765600000_atlas_rls_consolidation.sql",
      "1765500000_save_idea_with_links_invoker.sql",
      "1765700000_reconcile_unapplied_master_delta.sql",
    ]);
    // Files newer than the map are appended in repo order, never dropped.
    expect([...orders.live].sort()).toEqual([...orders.repo].sort());
    expect(orders.unmapped).toContain("1765800000_xp_integrity_hardening.sql");
  });

  it("leaves never-applied files out of the live order", () => {
    const orders = buildOrders(repoMigrationFiles(), map.rows, { from: 1764800000 });
    expect(orders.superseded).toContain("1765001000_award_xp_rpc.sql");
    expect(orders.live).not.toContain("1765001000_award_xp_rpc.sql");
    expect(orders.repo).toContain("1765001000_award_xp_rpc.sql");
  });
});

describe("read-only ledger proposal (#1069)", () => {
  const base = { files: repoMigrationFiles(), rows: map.rows, liveOnly: map.liveOnly };

  it("reports no blocking flags when the map already matches the live dump", () => {
    const result = proposeLedger({ ...base, live: snapshot });
    expect(snapshot.length).toBeGreaterThan(30);
    expect(result.ok).toBe(true);
    expect(result.proposedRows).toEqual([]);
    expect(result.flags.every((f) => f.kind === "unmapped-file")).toBe(true);
  });

  it("resolves an apply-time stamp to the right file", () => {
    const live = [
      ...snapshot,
      { version: "20261001090000", name: "xp_integrity_hardening" },
      { version: "20261001091500", name: "read_backup_snapshot" },
    ];
    const result = proposeLedger({ ...base, live });
    expect(result.proposedRows).toEqual([
      "| `1765800000_xp_integrity_hardening.sql` | `20261001090000` | — |",
      "| `1765900000_read_backup_snapshot.sql` | `20261001091500` | — |",
    ]);
    expect(result.ok).toBe(true);
    expect(formatLedgerProposal(result)).toContain("20261001090000");
  });

  it("flags a live name with no repo file, an ambiguous name and a renamed row", () => {
    const files = ["1_a_thing.sql", "2_dup_name.sql", "3_dup_name.sql", "4_other.sql"];
    const result = proposeLedger({
      files,
      rows: [{ file: "4_other.sql", liveVersions: ["900"], applied: true, note: "" }],
      liveOnly: [],
      live: [
        { version: "100", name: "ghost_migration" },
        { version: "101", name: "dup_name" },
        { version: "900", name: "renamed_elsewhere" },
      ],
    });
    const kinds = result.flags.map((f) => f.kind);
    expect(kinds).toContain("missing");
    expect(kinds).toContain("ambiguous");
    expect(kinds).toContain("name-mismatch");
    expect(result.ok).toBe(false);
    expect(result.proposedRows).toEqual([]);
    expect(result.liveOnlyRows).toEqual(["| `100` | `ghost_migration` |"]);
  });

  it("flags a second apply of an already mapped file and a stale map row", () => {
    const result = proposeLedger({
      files: ["1_a.sql"],
      rows: [{ file: "1_a.sql", liveVersions: ["10"], applied: true, note: "" }],
      liveOnly: [],
      live: [{ version: "11", name: "a" }],
    });
    expect(result.flags.map((f) => f.kind).sort()).toEqual(["duplicate-apply", "stale-row"]);
  });

  it("never opens a database connection or writes a file", () => {
    const src = [
      readFileSync(path.join(process.cwd(), "scripts", "migration-ledger.mjs"), "utf8"),
      readFileSync(path.join(process.cwd(), "scripts", "lib", "migration-ledger.mjs"), "utf8"),
    ].join("\n");
    expect(src).not.toMatch(/child_process|writeFile|appendFile|execFile|spawn/);
  });
});
