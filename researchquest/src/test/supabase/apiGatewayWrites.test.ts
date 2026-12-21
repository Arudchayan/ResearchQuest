import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PG17_AVAILABLE, startReplica, USER_A, USER_B, type Replica } from "./pg17ReplicaHarness";

const migration = (file: string) => readFileSync(path.resolve(process.cwd(), "../supabase/migrations", file), "utf8");
const lastLine = (output: string) => output.trim().split("\n").at(-1) ?? "";

describe.skipIf(!PG17_AVAILABLE)("API gateway conditional idea updates on PostgreSQL 17", () => {
  const IDEA = "33333333-3333-4333-8333-333333333333";
  let db: Replica;
  beforeAll(() => {
    db = startReplica();
    db.exec(`
      ALTER TABLE public.ideas
        ADD COLUMN stage varchar(50) DEFAULT 'Seed',
        ADD COLUMN linked_note_ids text[] DEFAULT '{}',
        ADD COLUMN linked_paper_ids text[] DEFAULT '{}';
      CREATE POLICY "own ideas" ON public.ideas TO authenticated
        USING ((select auth.uid()) = user_id) WITH CHECK ((select auth.uid()) = user_id);
      CREATE TRIGGER update_ideas_updated_at BEFORE UPDATE ON public.ideas
        FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
      CREATE TRIGGER update_notes_updated_at BEFORE UPDATE ON public.notes
        FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
    `);
    db.exec(migration("1796912607_idea_research_details.sql"));
    db.exec(migration("1796913700_save_idea_if_current.sql"));
  }, 30_000);
  afterAll(() => db?.stop());
  beforeEach(() => {
    db.exec(`DELETE FROM public.ideas; INSERT INTO public.ideas (id, user_id, title) VALUES ('${IDEA}', '${USER_A}', 'Original');`);
  });

  const revision = () => lastLine(db.exec(`SELECT to_json(updated_at) #>> '{}' FROM public.ideas WHERE id = '${IDEA}'`));
  const title = () => lastLine(db.exec(`SELECT title FROM public.ideas WHERE id = '${IDEA}'`));
  const save = (expected: string, next: string, owner = USER_A) => `
    SELECT (public.save_idea_with_links_if_current('${expected}', '${owner}', '${IDEA}', '${next}', NULL, 'Developing', '{}', '{}')).title;`;
  const session = (uid: string, sql: string) =>
    `SELECT set_config('app.uid', '${uid}', false); SET ROLE authenticated; ${sql}`;

  it("applies the first edit from a revision and rejects the second", () => {
    const read = revision();
    db.execAs(USER_A, save(read, "First"));
    expect(() => db.execAs(USER_A, save(read, "Stale"))).toThrow("idea is not at the expected revision");
    expect(title()).toBe("First");
    // The normal save still ran: a stage change is recorded in the history.
    expect(lastLine(db.exec(`SELECT jsonb_array_length(stage_history) FROM public.ideas WHERE id = '${IDEA}'`))).toBe("1");
    db.execAs(USER_A, save(revision(), "Reapplied"));
    expect(title()).toBe("Reapplied");
  });

  it("lets exactly one of several simultaneous edits through", async () => {
    const read = revision();
    const attempts = await Promise.allSettled(
      [1, 2, 3, 4].map((n) =>
        db.execAsync(session(USER_A, `BEGIN; ${save(read, `Edit ${n}`)} SELECT pg_sleep(0.2); COMMIT;`))
      ),
    );
    const winners = attempts.flatMap((attempt, index) => attempt.status === "fulfilled" ? [`Edit ${index + 1}`] : []);
    expect(winners).toHaveLength(1);
    expect(title()).toBe(winners[0]);
  });

  it("lets one of several simultaneous plain conditional updates match", async () => {
    // The statement PostgREST runs for PATCH ... updated_at=eq.<revision>.
    const read = lastLine(db.exec(`
      INSERT INTO public.notes (id, user_id, title) VALUES ('${IDEA}', '${USER_A}', 'Original')
      RETURNING to_json(updated_at) #>> '{}'`));
    const updated = await Promise.all(
      [1, 2, 3, 4].map((n) =>
        db.execAsync(`BEGIN; UPDATE public.notes SET title = 'Edit ${n}' WHERE id = '${IDEA}' AND updated_at = '${read}' RETURNING title; SELECT pg_sleep(0.2); COMMIT;`)
      ),
    );
    expect(updated.filter((output) => output.includes("Edit"))).toHaveLength(1);
  });

  it("does not let another user reach the idea", () => {
    expect(() => db.execAs(USER_B, save(revision(), "Taken", USER_B))).toThrow("idea is not at the expected revision");
    expect(() => db.execAs(USER_B, save(revision(), "Taken", USER_A))).toThrow("idea is not at the expected revision");
    expect(() => db.execAs(null, save(revision(), "Taken"))).toThrow(/permission denied/);
    expect(title()).toBe("Original");
  });
});

describe.skipIf(!PG17_AVAILABLE)("API gateway idempotent creates on PostgreSQL 17", () => {
  type Outcome = {
    outcome: "created" | "replayed" | "mismatch";
    result?: { data: Record<string, unknown>[]; errors: { index: number; error: string }[] };
  };
  const NOTE_COLUMNS = ["id", "user_id", "title", "markdown_body", "created_at", "updated_at"];
  let db: Replica;
  beforeAll(() => {
    db = startReplica();
    db.exec(migration("1796913701_api_idempotent_create.sql"));
  }, 30_000);
  afterAll(() => db?.stop());
  beforeEach(() => db.exec("DELETE FROM public.api_idempotency_keys; DELETE FROM public.notes; DELETE FROM public.tasks;"));

  const call = (opts: {
    owner?: string; credential?: string; key?: string; hash?: string; table?: string;
    rows?: Record<string, unknown>[]; errors?: unknown[]; batch?: boolean;
  } = {}) => {
    const rows = (opts.rows ?? [{ title: "A", markdown_body: "Text" }]).map((row, index) => ({ index, row }));
    return `SELECT public.api_create_idempotent('${opts.owner ?? USER_A}', '${opts.credential ?? "key-1"}', 'notes.create',
      '${opts.key ?? "retry-1"}', '${opts.hash ?? "hash-1"}', '${opts.table ?? "notes"}', ARRAY['${NOTE_COLUMNS.join("','")}'],
      '${JSON.stringify(rows)}'::jsonb, '${JSON.stringify(opts.errors ?? [])}'::jsonb, ${opts.batch ?? false});`;
  };
  const run = (opts?: Parameters<typeof call>[0]): Outcome => JSON.parse(lastLine(db.exec(`SET ROLE service_role; ${call(opts)}`)));
  const count = (table = "notes") => Number(lastLine(db.exec(`SELECT count(*) FROM public.${table}`)));

  it("replays the original result and leaves one row", () => {
    const original = run();
    expect(original.outcome).toBe("created");
    expect(Object.keys(original.result!.data[0]).sort()).toEqual([...NOTE_COLUMNS].sort());
    db.exec("UPDATE public.notes SET title = 'Edited'");
    expect(run()).toEqual({ outcome: "replayed", result: original.result });
    expect(count()).toBe(1);
  });

  it("creates one row when identical requests arrive together", async () => {
    const outputs = await Promise.all(
      [1, 2, 3, 4, 5].map(() => db.execAsync(`BEGIN; ${call()} SELECT pg_sleep(0.2); COMMIT;`)),
    );
    const outcomes = outputs.map((output) => JSON.parse(output.trim().split("\n")[0]) as Outcome);
    expect(outcomes.map(({ outcome }) => outcome).sort()).toEqual(["created", "replayed", "replayed", "replayed", "replayed"]);
    expect(new Set(outcomes.map(({ result }) => result!.data[0].id)).size).toBe(1);
    expect(count()).toBe(1);
  });

  it("lets a waiting retry create when the first request rolls back", async () => {
    const first = db.execAsync(`BEGIN; ${call()} SELECT pg_sleep(0.3); ROLLBACK;`);
    const [, second] = await Promise.all([first, db.execAsync(`SELECT pg_sleep(0.1); ${call()}`)]);
    expect(JSON.parse(lastLine(second)).outcome).toBe("created");
    expect(count()).toBe(1);
  });

  it("never shows one owner's or credential's result to another", () => {
    const mine = run();
    const theirs = run({ owner: USER_B });
    const otherCredential = run({ credential: "key-2" });
    expect([mine, theirs, otherCredential].map(({ outcome }) => outcome)).toEqual(["created", "created", "created"]);
    expect(theirs.result!.data[0].user_id).toBe(USER_B);
    expect(new Set([mine, theirs, otherCredential].map(({ result }) => result!.data[0].id)).size).toBe(3);
  });

  it("overwrites an owner smuggled into the row", () => {
    expect(run({ rows: [{ markdown_body: "Text", user_id: USER_B }] }).result!.data[0].user_id).toBe(USER_A);
  });

  it("reports a different request under the same key without its stored result", () => {
    run();
    expect(run({ hash: "hash-2" })).toEqual({ outcome: "mismatch" });
    expect(count()).toBe(1);
  });

  it("keeps the key unused when a single create fails", () => {
    expect(() => run({ rows: [{ markdown_body: "Text", title: "x".repeat(300) }] })).toThrow("value too long");
    expect(count("api_idempotency_keys")).toBe(0);
    expect(run().outcome).toBe("created");
  });

  it("records failed batch items in order and keeps column defaults for the rest", () => {
    const outcome = run({
      batch: true,
      rows: [{ markdown_body: "A" }, { markdown_body: "B", title: "x".repeat(300) }, { markdown_body: "C" }],
      errors: [{ index: 3, error: "markdown_body is required" }],
    });
    expect(outcome.result!.data.map((row) => [row.markdown_body, row.title])).toEqual([["A", null], ["C", null]]);
    expect(outcome.result!.data.every((row) => typeof row.created_at === "string")).toBe(true);
    expect(outcome.result!.errors.map(({ index }) => index)).toEqual([1, 3]);
    expect(count()).toBe(2);
  });

  it("frees a key after its retention window and clears other expired results", () => {
    run();
    run({ key: "old" });
    db.exec("UPDATE public.api_idempotency_keys SET expires_at = now() - interval '1 second'");
    expect(run({ hash: "hash-2" }).outcome).toBe("created");
    expect(count("api_idempotency_keys")).toBe(1);
    expect(lastLine(db.exec("SELECT expires_at - created_at = interval '24 hours' FROM public.api_idempotency_keys"))).toBe("t");
  });

  it("is reachable by the gateway's service role only", () => {
    run();
    expect(() => db.execAs(USER_A, call())).toThrow(/permission denied/);
    expect(() => db.execAs(null, call())).toThrow(/permission denied/);
    expect(() => db.execAs(USER_A, "SELECT * FROM public.api_idempotency_keys")).toThrow(/permission denied/);
    expect(() => run({ key: "k", table: "user_profiles" })).toThrow("unsupported table");
  });

  it("takes the arguments the gateway sends", () => {
    const source = readFileSync(path.resolve(process.cwd(), "../supabase/functions/api/_shared/idempotency.ts"), "utf8");
    const sent = [...source.matchAll(/^ {4}(p_\w+):/gm)].map((match) => match[1]);
    const declared = lastLine(db.exec("SELECT array_to_string(proargnames, ',') FROM pg_proc WHERE proname = 'api_create_idempotent'"));
    expect(sent).toEqual(declared.split(","));
  });
});
