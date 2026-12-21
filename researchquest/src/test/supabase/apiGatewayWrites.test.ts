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
