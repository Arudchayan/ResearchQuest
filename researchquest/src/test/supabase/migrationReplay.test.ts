/**
 * Clean-install and live-order replay as separate migration paths (#931).
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { readHistoryMap, parseHistoryMap } from "../../../scripts/lib/migration-history.mjs";
import { compareOrders, formatReplayReport } from "../../../scripts/lib/migration-replay.mjs";
import { PG_AVAILABLE } from "../../../scripts/lib/scratch-pg.mjs";

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

function fixture(files: Record<string, string>, mapRows: string): { dir: string; map: ReturnType<typeof parseHistoryMap> } {
  const dir = mkdtempSync(path.join(tmpdir(), "rq-replay-fixture-"));
  dirs.push(dir);
  for (const [name, sql] of Object.entries(files)) writeFileSync(path.join(dir, name), sql);
  const md = `## Repo file → live version\n\n| Repo file | Live version | PR |\n| --- | --- | --- |\n${mapRows}\n`;
  return { dir, map: parseHistoryMap(md) };
}

describe.skipIf(!PG_AVAILABLE)("migration replay on scratch databases", () => {
  it("the repository's real migrations reach one contract in both orders", () => {
    const result = compareOrders(readHistoryMap());
    expect(formatReplayReport(result)).toContain("PASS repo order");
    expect(result.repo.ok).toBe(true);
    expect(result.live.ok).toBe(true);
    expect(result.orders.live.slice(0, 2)).toEqual([
      "1765600000_atlas_rls_consolidation.sql",
      "1765500000_save_idea_with_links_invoker.sql",
    ]);
    expect(result.contractDiff).toEqual({ onlyInA: [], onlyInB: [] });
    expect(result.ok).toBe(true);
  }, 120_000);

  const files = {
    "100_create_widgets.sql": "CREATE TABLE public.widgets (id int PRIMARY KEY);",
    "200_add_widget_label.sql": "ALTER TABLE public.widgets ADD COLUMN label text;",
  };

  it("passes when both orders agree", () => {
    const { dir, map } = fixture(
      files,
      "| `100_create_widgets.sql` | `1001` | — |\n| `200_add_widget_label.sql` | `1002` | — |",
    );
    const result = compareOrders(map, { migrationsDir: dir, from: 0 });
    expect(result.ok).toBe(true);
  }, 60_000);

  it("fails only the live order when a migration works in filename order but not as applied live", () => {
    // Recorded live order applied 200 before 100, so ALTER ran before CREATE.
    const { dir, map } = fixture(
      files,
      "| `100_create_widgets.sql` | `1002` | — |\n| `200_add_widget_label.sql` | `1001` | — |",
    );
    const result = compareOrders(map, { migrationsDir: dir, from: 0 });
    expect(result.repo.ok).toBe(true); // clean install still passes independently
    expect(result.live.ok).toBe(false);
    expect(result.live.steps.find((s: { status: string }) => s.status === "failed")?.file).toBe("200_add_widget_label.sql");
    expect(result.ok).toBe(false);
    const report = formatReplayReport(result);
    expect(report).toContain("PASS repo order");
    expect(report).toMatch(/FAIL live order[\s\S]*FAILED 200_add_widget_label\.sql/);
  }, 60_000);

  it("fails when both orders apply but end in different schemas", () => {
    const { dir, map } = fixture(
      {
        "100_a.sql": "CREATE TABLE public.t (id int PRIMARY KEY, v text);",
        "200_b.sql": "ALTER TABLE public.t ALTER COLUMN v TYPE varchar(5);",
        "300_c.sql": "ALTER TABLE public.t ALTER COLUMN v TYPE text;",
      },
      "| `100_a.sql` | `1` | — |\n| `200_b.sql` | `3` | — |\n| `300_c.sql` | `2` | — |",
    );
    const result = compareOrders(map, { migrationsDir: dir, from: 0 });
    expect(result.repo.ok && result.live.ok).toBe(true);
    expect(result.contractDiff.onlyInA).toContain("column t.v text");
    expect(result.contractDiff.onlyInB).toContain("column t.v character varying(5)");
    expect(result.ok).toBe(false);
  }, 60_000);

  describe("tables created by a replayed migration", () => {
    const snapshot = "CREATE TABLE gadgets (id int PRIMARY KEY, label text);";
    const replay = (migration: string, from = 0) => {
      const { dir, map } = fixture(
        { "100_create_gadgets.sql": migration },
        "| `100_create_gadgets.sql` | `1` | — |",
      );
      const tablesDir = mkdtempSync(path.join(tmpdir(), "rq-replay-tables-"));
      dirs.push(tablesDir);
      writeFileSync(path.join(tablesDir, "gadgets.sql"), snapshot);
      return compareOrders(map, { migrationsDir: dir, tablesDir, from });
    };

    it("are not pre-created by the baseline", () => {
      const result = replay("CREATE TABLE public.gadgets (id int PRIMARY KEY, label text);");
      expect(formatReplayReport(result)).toContain("migration replay OK");
    }, 60_000);

    it.each(["CREATE TABLE", "CREATE TABLE IF NOT EXISTS"])(
      "fail when %s disagrees with the supabase/tables file",
      (create) => {
        const result = replay(`${create} public.gadgets (id int PRIMARY KEY, size int);`);
        expect(result.ok).toBe(false);
        const report = formatReplayReport(result);
        expect(report).toContain("SHAPE gadgets: only in supabase/tables: column label text");
        expect(report).toContain("SHAPE gadgets: only in the migrations: column size integer");
      },
      60_000,
    );

    it("still come from the baseline when their migration is older than the window", () => {
      const result = replay("CREATE TABLE public.gadgets (id int PRIMARY KEY);", 200);
      expect(result.ok).toBe(true);
      expect(Object.keys(result.repo.projection.tables)).toContain("gadgets");
    }, 60_000);
  });
});
