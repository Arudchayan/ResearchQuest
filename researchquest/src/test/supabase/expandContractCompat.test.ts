// @vitest-environment jsdom
/**
 * Expand-and-contract compatibility fixture (#1068): old client x new schema,
 * new client x schema before and after backfill, and the contract step.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runClientCalls, summarizeCompat } from "../../../scripts/lib/client-compat.mjs";
import { buildContractScratch } from "../../../scripts/lib/app-contract.mjs";
import { PG_AVAILABLE, startScratch } from "../../../scripts/lib/scratch-pg.mjs";

const OLD_CALLS = [
  { name: "old insert (no status)", sql: "INSERT INTO public.compat_jobs (title) VALUES ('old')" },
  { name: "old list", sql: "SELECT id, title, done FROM public.compat_jobs ORDER BY title", expectRows: 2 },
  { name: "old update", sql: "UPDATE public.compat_jobs SET done = true WHERE title = 'seed-1'" },
];
const NEW_CALLS = [
  { name: "new insert (status)", sql: "INSERT INTO public.compat_jobs (title, status) VALUES ('new', 'open')" },
  {
    name: "new list tolerates unbackfilled rows",
    sql: "SELECT id, title, COALESCE(status, CASE WHEN done THEN 'closed' ELSE 'open' END) FROM public.compat_jobs",
    expectRows: 2,
  },
];

describe("client call runner", () => {
  it.skipIf(!PG_AVAILABLE)("rolls back every call so the fixture is never changed", () => {
    const scratch = startScratch();
    try {
      scratch.exec("CREATE TABLE public.t (id int PRIMARY KEY, v text)");
      const results = runClientCalls(scratch, [
        { name: "insert", sql: "INSERT INTO public.t VALUES (1, 'x')" },
        { name: "bad column", sql: "SELECT nope FROM public.t" },
        { name: "empty read", sql: "SELECT id FROM public.t", expectRows: 1 },
      ]);
      expect(results.map((r: { ok: boolean }) => r.ok)).toEqual([true, false, false]);
      expect(results[1].error).toMatch(/column "nope" does not exist/);
      expect(results[2].error).toMatch(/expected at least 1/);
      expect(scratch.exec("SELECT count(*) FROM public.t").trim()).toBe("0");
    } finally {
      scratch.stop();
    }
  });
});

describe.skipIf(!PG_AVAILABLE)("expand → backfill → contract", () => {
  let scratch: ReturnType<typeof startScratch>;
  beforeAll(() => {
    scratch = startScratch();
    scratch.exec(
      "CREATE TABLE public.compat_jobs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text NOT NULL, done boolean NOT NULL DEFAULT false); " +
        "INSERT INTO public.compat_jobs (title) VALUES ('seed-1'), ('seed-2')",
    );
  });
  afterAll(() => scratch?.stop());

  it("old client works on the original schema", () => {
    expect(runClientCalls(scratch, OLD_CALLS).every((r: { ok: boolean }) => r.ok)).toBe(true);
  });

  it("after the additive expand, old and new clients both work before backfill", () => {
    scratch.exec("ALTER TABLE public.compat_jobs ADD COLUMN status text");
    expect(summarizeCompat("old", runClientCalls(scratch, OLD_CALLS))).toBe("old: ok (3 call(s))");
    expect(summarizeCompat("new", runClientCalls(scratch, NEW_CALLS))).toBe("new: ok (2 call(s))");
  });

  it("after backfill, normal old and new activity stays readable", () => {
    scratch.exec("UPDATE public.compat_jobs SET status = CASE WHEN done THEN 'closed' ELSE 'open' END WHERE status IS NULL");
    expect(runClientCalls(scratch, OLD_CALLS).every((r: { ok: boolean }) => r.ok)).toBe(true);
    expect(runClientCalls(scratch, NEW_CALLS).every((r: { ok: boolean }) => r.ok)).toBe(true);
  });

  it("a narrowed schema (NOT NULL without default) breaks old inserts and blocks retiring them", () => {
    scratch.exec("ALTER TABLE public.compat_jobs ALTER COLUMN status SET NOT NULL");
    try {
      const old = runClientCalls(scratch, OLD_CALLS);
      expect(old.find((r: { name: string }) => r.name === "old insert (no status)")).toMatchObject({
        ok: false,
        error: expect.stringContaining('null value in column "status"'),
      });
      expect(summarizeCompat("old", old)).toContain("1/3 failed");
      // The new client is unaffected, which is exactly why the narrowing looks safe in new-client tests alone.
      expect(runClientCalls(scratch, NEW_CALLS).every((r: { ok: boolean }) => r.ok)).toBe(true);
    } finally {
      scratch.exec("ALTER TABLE public.compat_jobs ALTER COLUMN status DROP NOT NULL");
    }
  });

  it("dropping the old column is only safe once old calls are retired", () => {
    scratch.exec("ALTER TABLE public.compat_jobs DROP COLUMN done");
    const old = runClientCalls(scratch, OLD_CALLS);
    expect(old.filter((r: { ok: boolean }) => !r.ok).map((r: { name: string }) => r.name)).toEqual([
      "old list",
      "old update",
    ]);
  });
});

describe.skipIf(!PG_AVAILABLE)("latest additive migrations keep prior client calls working", () => {
  let scratch: ReturnType<typeof buildContractScratch>;
  beforeAll(() => {
    scratch = buildContractScratch();
    scratch.exec("INSERT INTO auth.users (id) VALUES ('11111111-1111-1111-1111-111111111111')");
  }, 120_000);
  afterAll(() => scratch?.stop());

  it("papers: an insert without venue/publisher/work_type and one with them both succeed and read back", () => {
    const user = "'11111111-1111-1111-1111-111111111111'";
    const results = runClientCalls(scratch, [
      { name: "previous client insert", sql: `INSERT INTO public.papers (user_id, title) VALUES (${user}, 'p')` },
      {
        name: "current client insert",
        sql: `INSERT INTO public.papers (user_id, title, venue, publisher, work_type) VALUES (${user}, 'p', 'Nature', 'Springer', 'journal-article')`,
      },
      { name: "previous client select", sql: "SELECT id, title, abstract, status FROM public.papers" },
    ]);
    expect(results.filter((r: { ok: boolean }) => !r.ok)).toEqual([]);
  });
});
