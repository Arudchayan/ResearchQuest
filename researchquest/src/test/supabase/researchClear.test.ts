import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PG17_AVAILABLE, USER_A, USER_B, startReplica, type Replica } from "./pg17ReplicaHarness";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const fromRoot = (relative: string) => path.join(repoRoot, relative);
const SQL = "supabase/migrations/1796901720_atomic_research_backup_clear.sql";
const ATTEMPT = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const NOTE_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const NOTE_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const TOPIC_A = "11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PDF_A = "11111111-aaaa-4aaa-8aaa-bbbbbbbbbbbb";
const IDEA_A = "11111111-aaaa-4aaa-8aaa-cccccccccccc";
const QUEST_A = "11111111-aaaa-4aaa-8aaa-dddddddddddd";
const NEW_NOTE = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const TABLES = ["notes", "papers", "ideas", "tasks", "topics", "topic_notes", "topic_papers", "topic_ideas", "topic_quests"];
const LINKS = ["topic_notes", "topic_papers", "topic_ideas"];
type Snapshot = { rows: Record<string, { id: string; user_id: string; progress_count?: number }[]>; fingerprint: string };

describe.skipIf(!PG17_AVAILABLE)("atomic clear (disposable PostgreSQL 17)", () => {
  let db: Replica;
  const snapshot = (uid = USER_A, replica = db) =>
    replica.jsonAs<{ snapshot: Snapshot }>(uid, "SELECT public.research_clear_snapshot() AS snapshot").snapshot;
  const clear = (fingerprint: string, uid = USER_A, replica = db) =>
    replica.jsonAs<{ status: string }>(uid, `SELECT public.research_clear_if_current('${ATTEMPT}', '${fingerprint}') AS status`).status;

  async function installCandidate(replica: Replica) {
    // The XP replica has the five parents and quest table. Add the real
    // junction definitions and the quest field needed by the snapshot test.
    for (const table of LINKS) {
      replica.exec(await readFile(fromRoot(`supabase/tables/${table}.sql`), "utf8"));
      replica.exec(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`);
    }
    for (const table of TABLES) {
      replica.exec(`CREATE POLICY clear_fixture_owner_read ON public.${table}
        FOR SELECT TO authenticated USING (auth.uid() = user_id);`);
    }
    replica.exec("ALTER TABLE public.topic_quests ADD COLUMN progress_count integer NOT NULL DEFAULT 0;");
    replica.exec(await readFile(fromRoot(SQL), "utf8"));
  }
  beforeAll(async () => {
    db = startReplica();
    await installCandidate(db);
  }, 30_000);
  afterAll(() => db?.stop());

  beforeEach(() => {
    db.exec(`
      TRUNCATE public.research_clear_receipts, ${TABLES.map(table => `public.${table}`).join(", ")} CASCADE;
      INSERT INTO public.notes (id, user_id, title) VALUES
        ('${NOTE_A}', '${USER_A}', 'First note'), ('${NOTE_B}', '${USER_B}', 'Second account');
      INSERT INTO public.topics (id, user_id, name) VALUES ('${TOPIC_A}', '${USER_A}', 'Topic');
      INSERT INTO public.papers (id, user_id, title) VALUES ('${PDF_A}', '${USER_A}', 'Paper');
      INSERT INTO public.ideas (id, user_id, title) VALUES ('${IDEA_A}', '${USER_A}', 'Idea');
      INSERT INTO public.tasks (user_id, title) VALUES ('${USER_A}', 'Task');
      INSERT INTO public.topic_notes (user_id, topic_id, note_id) VALUES ('${USER_A}', '${TOPIC_A}', '${NOTE_A}');
      INSERT INTO public.topic_papers (user_id, topic_id, paper_id) VALUES ('${USER_A}', '${TOPIC_A}', '${PDF_A}');
      INSERT INTO public.topic_ideas (user_id, topic_id, idea_id) VALUES ('${USER_A}', '${TOPIC_A}', '${IDEA_A}');
      INSERT INTO public.topic_quests (id, user_id, topic_id, progress_count)
        VALUES ('${QUEST_A}', '${USER_A}', '${TOPIC_A}', 2);
    `);
  });

  it("backs up nine owner-scoped collections and denies anonymous reads and receipt access", () => {
    const backup = snapshot();
    expect(Object.values(backup.rows).map(rows => rows.length)).toEqual(Array(9).fill(1));
    expect(Object.values(backup.rows).flat().every(row => row.user_id === USER_A)).toBe(true);
    expect(backup.rows.topicQuests).toMatchObject([{ id: QUEST_A, progress_count: 2 }]);
    expect(snapshot().fingerprint).toBe(backup.fingerprint);
    expect(() => db.execAs(null, "SELECT public.research_clear_snapshot()")).toThrow(/permission denied/);
    expect(() => db.execAs(USER_A, "SELECT * FROM public.research_clear_receipts")).toThrow(/permission denied/);
    expect(clear(backup.fingerprint, USER_B)).toBe("stale");
    expect(snapshot(USER_B).rows.notes).toMatchObject([{ id: NOTE_B }]);
  });

  it("detects a same-ID progress edit from another connection before deleting anything", () => {
    const backup = snapshot();
    db.exec(`UPDATE public.topic_quests SET progress_count = 3 WHERE id = '${QUEST_A}'`);
    const current = snapshot();
    expect(clear(backup.fingerprint)).toBe("stale");
    expect(snapshot()).toEqual(current);
    expect(current.rows.topicQuests).toMatchObject([{ progress_count: 3 }]);
  });

  it("clears one account and replays a lost response without deleting later writes", () => {
    const backup = snapshot();
    expect(clear(backup.fingerprint)).toBe("cleared");
    expect(Object.values(snapshot().rows).every(rows => !rows.length)).toBe(true);
    db.exec(`INSERT INTO public.notes (id, user_id, title) VALUES ('${NEW_NOTE}', '${USER_A}', 'Later note')`);
    expect(clear(backup.fingerprint)).toBe("replayed");
    expect(snapshot().rows.notes).toMatchObject([{ id: NEW_NOTE }]);
    expect(snapshot(USER_B).rows.notes).toMatchObject([{ id: NOTE_B }]);
  });

  it("preserves a legacy foreign-owner child under the current ownership trigger", async () => {
    const legacy = startReplica({
      seedBeforeMigrations(exec) {
        exec(`
          INSERT INTO auth.users (id) VALUES ('${USER_A}'), ('${USER_B}');
          INSERT INTO public.topics (id, user_id, name) VALUES ('${TOPIC_A}', '${USER_A}', 'Legacy topic');
          INSERT INTO public.topic_quests (user_id, topic_id) VALUES ('${USER_B}', '${TOPIC_A}');
        `);
      },
    });
    try {
      await installCandidate(legacy);
      // Existing old rows are intentionally not repaired by the ownership
      // migration. New violations must still be rejected during the test.
      expect(() => legacy.exec(`INSERT INTO public.topic_quests (user_id, topic_id)
        VALUES ('${USER_B}', '${TOPIC_A}')`)).toThrow(/ownership violation/);
      const both = [snapshot(USER_A, legacy), snapshot(USER_B, legacy)];
      expect(both[1].rows.topicQuests).toHaveLength(1);
      expect(clear(both[0].fingerprint, USER_A, legacy)).toBe("ownership_conflict");
      expect([snapshot(USER_A, legacy), snapshot(USER_B, legacy)]).toEqual(both);
    } finally {
      legacy.stop();
    }
  }, 30_000);

  it("rejects a same-count row replacement without deleting the replacement", () => {
    const backup = snapshot();
    db.exec(`
      DELETE FROM public.tasks WHERE user_id = '${USER_A}';
      INSERT INTO public.tasks (user_id, title) VALUES ('${USER_A}', 'Replacement');
    `);
    const current = snapshot();
    expect(current.rows.tasks).toHaveLength(backup.rows.tasks.length);
    expect(current.rows.tasks[0].id).not.toBe(backup.rows.tasks[0].id);
    expect(clear(backup.fingerprint)).toBe("stale");
    expect(snapshot()).toEqual(current);
  });

  it("rolls back earlier deletions if another table rejects the clear", () => {
    const backup = snapshot();
    db.exec(`
      CREATE FUNCTION public.test_reject_paper_delete() RETURNS trigger LANGUAGE plpgsql
        AS $$ BEGIN RAISE EXCEPTION 'synthetic delete failure'; END $$;
      CREATE TRIGGER test_reject_paper_delete BEFORE DELETE ON public.papers
        FOR EACH ROW EXECUTE FUNCTION public.test_reject_paper_delete();
    `);
    try {
      expect(() => clear(backup.fingerprint)).toThrow(/synthetic delete failure/);
      expect(snapshot()).toEqual(backup);
      expect(db.exec("SELECT count(*) FROM public.research_clear_receipts").trim()).toBe("0");
    } finally {
      db.exec("DROP TRIGGER test_reject_paper_delete ON public.papers; DROP FUNCTION public.test_reject_paper_delete();");
    }
    expect(clear(backup.fingerprint)).toBe("cleared");
  });
});
