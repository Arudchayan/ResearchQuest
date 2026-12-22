/**
 * Batched, resumable backfill procedure (#1067).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { renderBackfill } from "../../../scripts/lib/backfill-template.mjs";
import { PG_AVAILABLE, startScratch } from "../../../scripts/lib/scratch-pg.mjs";

const spec = {
  job: "demo_local_date",
  table: "backfill_demo",
  key: "id",
  set: "local_date = t.created_at::date, touched = t.touched + 1",
  pending: "local_date IS NULL",
  batchSize: 10,
};

describe("renderBackfill validation", () => {
  it("rejects unsafe identifiers, stacked statements and bad batch sizes", () => {
    expect(() => renderBackfill({ ...spec, table: "tasks; DROP TABLE x" })).toThrow(/identifier/);
    expect(() => renderBackfill({ ...spec, pending: "true; DELETE FROM t" })).toThrow(/semicolons/);
    expect(() => renderBackfill({ ...spec, batchSize: 0 })).toThrow(/batchSize/);
    expect(() => renderBackfill({ ...spec, job: "Has Space" })).toThrow(/job/);
  });

  it("emits register, batch and verify steps keyed on the resumable key", () => {
    const sql = renderBackfill(spec);
    expect(sql.register).toContain("count(*)");
    expect(sql.batch).toContain("ORDER BY t.id LIMIT 10");
    expect(sql.batch).toContain("last_key");
    expect(sql.progressTable).toContain("ENABLE ROW LEVEL SECURITY");
  });
});

describe.skipIf(!PG_AVAILABLE)("batched backfill on a seeded scratch table", () => {
  let scratch: ReturnType<typeof startScratch>;
  const sql = renderBackfill(spec);
  const rows = () =>
    scratch.exec(
      "SELECT count(*), count(*) FILTER (WHERE local_date IS NULL), min(touched), max(touched) FROM public.backfill_demo",
    ).trim();
  const progress = () => scratch.exec(sql.verify).trim();

  beforeAll(() => {
    scratch = startScratch();
    scratch.exec(
      "CREATE TABLE public.backfill_demo (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), " +
        "created_at timestamptz NOT NULL, local_date date, touched int NOT NULL DEFAULT 0); " +
        "INSERT INTO public.backfill_demo (created_at) SELECT timestamptz '2026-01-01' + g * interval '1 day' FROM generate_series(1, 47) g",
    );
    scratch.execFile(sql.progressTable);
  });
  afterAll(() => scratch?.stop());

  it("estimates rows before touching any", () => {
    scratch.exec(sql.register);
    expect(progress()).toBe("0|47|running|47");
  });

  it("a stopped run leaves nothing half-done and resumes exactly once", () => {
    expect(scratch.exec(sql.batch).trim()).toBe("10|47|running");
    expect(scratch.exec(sql.batch).trim()).toBe("20|47|running");

    // Crash mid-batch: the batch and its progress update roll back together.
    scratch.exec(`BEGIN; ${sql.batch.trim().replace(/;$/, "")}; ROLLBACK;`);
    expect(progress()).toBe("20|47|running|27");

    // Resume in a new session until the job reports done.
    let guard = 0;
    while (!/done/.test(scratch.exec(sql.batch)) && guard++ < 20);
    expect(progress()).toBe("47|47|done|0");
    // Every row changed exactly once.
    expect(rows()).toBe("47|0|1|1");
  });

  it("a finished job is inert when the batch is run again", () => {
    expect(scratch.exec(sql.batch).trim()).toBe("");
    expect(rows()).toBe("47|0|1|1");
  });

  it("registering twice does not reset progress", () => {
    scratch.exec(sql.register);
    expect(progress()).toBe("47|47|done|0");
  });
});
