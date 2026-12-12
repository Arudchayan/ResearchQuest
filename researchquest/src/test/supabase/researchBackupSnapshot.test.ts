import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PG17_AVAILABLE, startReplica, USER_A, USER_B, type Replica } from "./pg17ReplicaHarness";

const LINKS = ["topic_notes", "topic_papers", "topic_ideas"];
const OWNER_TABLES = ["notes", "papers", "ideas", "tasks", "topics", ...LINKS, "topic_quests"];
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const fromRoot = (relative: string) => path.join(repoRoot, relative);
const candidate = fromRoot("supabase/migrations/1797063400_research_backup_snapshot.sql");
type Row = { id: string; user_id: string; note_id?: string; title?: string };
type Backup = { ownerId: string; user: { id: string; username: string }; rows: Record<string, Row[]> };

describe.skipIf(!PG17_AVAILABLE)("read-only ordinary backup snapshot", () => {
  let db: Replica;
  const get = (id: string) => db.jsonAs<{ backup: Backup }>(id,
    "SELECT public.research_backup_snapshot() AS backup").backup;

  beforeAll(async () => {
    db = startReplica();
    for (const table of LINKS) {
      db.exec(await readFile(fromRoot(`supabase/tables/${table}.sql`), "utf8"));
      db.exec(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`);
    }
    for (const table of OWNER_TABLES) {
      db.exec(`CREATE POLICY backup_fixture_owner_read ON public.${table}
        FOR SELECT TO authenticated USING (auth.uid() = user_id);`);
    }
    db.exec(await readFile(candidate, "utf8"));
    db.exec(`
      INSERT INTO public.user_profiles (id, username) VALUES ('${USER_A}', 'Fixture A'), ('${USER_B}', 'Fixture B')
      ON CONFLICT (id) DO UPDATE SET username = excluded.username;
      INSERT INTO public.notes (id, user_id, title)
      SELECT ('a0000000-0000-4000-8000-' || lpad(i::text,12,'0'))::uuid, '${USER_A}', 'Fixture ' || i
      FROM generate_series(1,501) AS i;
      INSERT INTO public.notes (user_id, title) VALUES ('${USER_B}', 'Fixture B note');
      INSERT INTO public.topics (id, user_id, name)
      VALUES ('b0000000-0000-4000-8000-000000000001', '${USER_A}', 'Fixture A topic');
      INSERT INTO public.topic_notes (user_id, topic_id, note_id)
      VALUES ('${USER_A}', 'b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001');
    `);
  }, 30_000);

  afterAll(() => db?.stop());

  it("returns one owner's profile and every row without pagination, and the other owner separately", () => {
    const a = get(USER_A);
    const b = get(USER_B);
    expect(a.ownerId).toBe(USER_A);
    expect(a.user).toMatchObject({ id: USER_A, username: "Fixture A" });
    expect(Object.keys(a.rows).sort()).toEqual(
      ["notes", "papers", "ideas", "tasks", "topics", "topicNotes", "topicPapers", "topicIdeas", "topicQuests"].sort(),
    );
    expect(a.rows.notes).toHaveLength(501);
    expect(Object.values(a.rows).flat().every((row) => row.user_id === USER_A)).toBe(true);
    expect(b.user).toMatchObject({ id: USER_B, username: "Fixture B" });
    expect(b.rows.notes).toMatchObject([{ user_id: USER_B, title: "Fixture B note" }]);
    expect(b.rows.topicNotes).toEqual([]);
  });

  it("returns mutually consistent links and rows on either side of a same-count replacement", () => {
    const before = get(USER_A);
    const original = "a0000000-0000-4000-8000-000000000001";
    const replacement = "a0000000-0000-4000-8000-000000000999";
    expect(before.rows.topicNotes).toMatchObject([{ note_id: original }]);
    db.exec(`
      BEGIN;
      DELETE FROM public.notes WHERE id = '${original}';
      INSERT INTO public.notes (id, user_id, title) VALUES ('${replacement}', '${USER_A}', 'Replacement');
      INSERT INTO public.topic_notes (user_id, topic_id, note_id)
      VALUES ('${USER_A}', 'b0000000-0000-4000-8000-000000000001', '${replacement}');
      COMMIT;
    `);
    const after = get(USER_A);
    expect(after.rows.notes).toHaveLength(before.rows.notes.length);
    expect(after.rows.notes.some((row) => row.id === original)).toBe(false);
    expect(after.rows.notes.some((row) => row.id === replacement)).toBe(true);
    expect(after.rows.notes.some((row) => row.id === "a0000000-0000-4000-8000-000000000501")).toBe(true);
    expect(after.rows.topicNotes).toMatchObject([{ note_id: replacement }]);
  });

  it("rejects a request without an authenticated account", () => {
    expect(() => db.execAs(null, "SELECT public.research_backup_snapshot()")).toThrow(/permission denied/);
  });
});
