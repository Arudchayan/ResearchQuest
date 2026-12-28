/** `research_clear_if_current` on the schema a new environment gets. */
import { type ChildProcess, spawn } from "node:child_process";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { bootstrapScratch } from "../../../scripts/lib/new-environment.mjs";
import { MIGRATIONS_DIR, PG_AVAILABLE, startScratch } from "../../../scripts/lib/scratch-pg.mjs";

const USER_A = "11111111-1111-1111-1111-111111111111";
const USER_B = "22222222-2222-2222-2222-222222222222";
const ATTEMPT = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const NOTE_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const NOTE_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const TOPIC_A = "11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PDF_A = "11111111-aaaa-4aaa-8aaa-bbbbbbbbbbbb";
const IDEA_A = "11111111-aaaa-4aaa-8aaa-cccccccccccc";
const QUEST_A = "11111111-aaaa-4aaa-8aaa-dddddddddddd";
const NEW_NOTE = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const TABLES = ["notes", "papers", "ideas", "tasks", "topics", "topic_notes", "topic_papers", "topic_ideas", "topic_quests"];
type Snapshot = { rows: Record<string, { id: string; user_id: string; progress_count?: number }[]>; fingerprint: string };

const as = (uid: string | null) =>
  `SELECT set_config('app.uid', '${uid ?? ""}', false); SET ROLE ${uid ? "authenticated" : "anon"};`;
const clearSql = (fingerprint: string) => `SELECT public.research_clear_if_current('${ATTEMPT}', '${fingerprint}')`;

describe.skipIf(!PG_AVAILABLE)("clearing an account's research data", () => {
  let db: ReturnType<typeof startScratch>;
  const execAs = (uid: string | null, sql: string) => db.exec(`${as(uid)} ${sql}`).trim().split("\n").at(-1)!;
  const snapshot = (uid = USER_A): Snapshot => JSON.parse(execAs(uid, "SELECT public.research_clear_snapshot()"));
  const clear = (fingerprint: string, uid = USER_A) => execAs(uid, clearSql(fingerprint));

  /** Another connection that has run `sql` and keeps its transaction open. */
  const open: ChildProcess[] = [];
  async function openTransaction(uid: string, sql: string) {
    const psql = spawn(path.join(db.binDir, "psql"), [
      "-h", db.socketDir, "-U", "postgres", "-d", "postgres", "-XqAt", "-v", "ON_ERROR_STOP=1",
    ]);
    open.push(psql);
    let out = "";
    let err = "";
    const reached = (marker: string) =>
      new Promise<string>((resolve, reject) => {
        const check = () => out.includes(marker) && resolve(out);
        psql.stdout.on("data", check);
        psql.on("close", () => reject(new Error(err || "psql closed")));
        check();
      });
    psql.stdout.on("data", (chunk) => (out += chunk));
    psql.stderr.on("data", (chunk) => (err += chunk));
    psql.stdin.write(`${as(uid)}\nBEGIN;\n${sql};\n\\echo OPEN\n`);
    const output = await reached("OPEN");
    return {
      output,
      commit: () => {
        psql.stdin.write("COMMIT;\n\\echo COMMITTED\n");
        return reached("COMMITTED");
      },
    };
  }
  afterEach(() => {
    for (const psql of open.splice(0)) psql.kill();
  });

  beforeAll(() => {
    db = startScratch({ bootstrap: "platform" });
    bootstrapScratch(db);
    db.exec(`INSERT INTO auth.users (id) VALUES ('${USER_A}'), ('${USER_B}')`);
  }, 30_000);
  afterAll(() => db?.stop());

  beforeEach(() => {
    db.exec(`
      TRUNCATE public.research_clear_receipts, ${TABLES.map(table => `public.${table}`).join(", ")} CASCADE;
      INSERT INTO public.notes (id, user_id, markdown_body) VALUES
        ('${NOTE_A}', '${USER_A}', 'First note'), ('${NOTE_B}', '${USER_B}', 'Second account');
      INSERT INTO public.topics (id, user_id, name) VALUES ('${TOPIC_A}', '${USER_A}', 'Topic');
      INSERT INTO public.papers (id, user_id, title) VALUES ('${PDF_A}', '${USER_A}', 'Paper');
      INSERT INTO public.ideas (id, user_id, title, description) VALUES ('${IDEA_A}', '${USER_A}', 'Idea', 'Text');
      INSERT INTO public.tasks (user_id, title) VALUES ('${USER_A}', 'Task');
      INSERT INTO public.topic_notes (user_id, topic_id, note_id) VALUES ('${USER_A}', '${TOPIC_A}', '${NOTE_A}');
      INSERT INTO public.topic_papers (user_id, topic_id, paper_id) VALUES ('${USER_A}', '${TOPIC_A}', '${PDF_A}');
      INSERT INTO public.topic_ideas (user_id, topic_id, idea_id) VALUES ('${USER_A}', '${TOPIC_A}', '${IDEA_A}');
      INSERT INTO public.topic_quests (id, user_id, topic_id, objective, progress_count)
        VALUES ('${QUEST_A}', '${USER_A}', '${TOPIC_A}', 'Read', 2);
    `);
  });

  it("backs up nine owner-scoped collections and denies anonymous reads and receipt access", () => {
    const backup = snapshot();
    expect(Object.values(backup.rows).map(rows => rows.length)).toEqual(Array(9).fill(1));
    expect(Object.values(backup.rows).flat().every(row => row.user_id === USER_A)).toBe(true);
    expect(backup.rows.topicQuests).toMatchObject([{ id: QUEST_A, progress_count: 2 }]);
    expect(snapshot().fingerprint).toBe(backup.fingerprint);
    expect(() => execAs(null, "SELECT public.research_clear_snapshot()")).toThrow(/permission denied/);
    expect(() => execAs(USER_A, "SELECT * FROM public.research_clear_receipts")).toThrow(/permission denied/);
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
    db.exec(`INSERT INTO public.notes (id, user_id, markdown_body) VALUES ('${NEW_NOTE}', '${USER_A}', 'Later note')`);
    expect(clear(backup.fingerprint)).toBe("replayed");
    expect(snapshot().rows.notes).toMatchObject([{ id: NEW_NOTE }]);
    expect(snapshot(USER_B).rows.notes).toMatchObject([{ id: NOTE_B }]);
  });

  it("keeps another account's old link to a topic, and so clears nothing", () => {
    const link = `INSERT INTO public.topic_quests (user_id, topic_id, objective) VALUES ('${USER_B}', '${TOPIC_A}', 'Old')`;
    expect(() => db.exec(link)).toThrow(/ownership violation/);
    // Rows from before that check still exist, and were deliberately not repaired.
    db.exec(`SET session_replication_role = replica; ${link}`);
    const both = [snapshot(USER_A), snapshot(USER_B)];
    expect(both[1].rows.topicQuests).toHaveLength(1);
    expect(clear(both[0].fingerprint)).toBe("ownership_conflict");
    expect([snapshot(USER_A), snapshot(USER_B)]).toEqual(both);
  });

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

  it("is not installed on a database without the snapshot it relies on", () => {
    const migration = path.join(MIGRATIONS_DIR, "1796915500_clear_without_table_locks.sql");
    db.exec("ALTER FUNCTION public.research_clear_snapshot() RENAME TO moved_snapshot");
    try {
      expect(() => db.applyFile(migration)).toThrow(/research_clear_snapshot\(\) is missing: apply 1796912602/);
    } finally {
      db.exec("ALTER FUNCTION public.moved_snapshot() RENAME TO research_clear_snapshot");
    }
  });

  describe("while another connection is open", () => {
    const note = (id: string, uid: string) =>
      `INSERT INTO public.notes (id, user_id, markdown_body) VALUES ('${id}', '${uid}', 'New')`;

    it("another account keeps writing during a clear", async () => {
      const clearing = await openTransaction(USER_A, clearSql(snapshot().fingerprint));
      expect(clearing.output).toContain("cleared");
      execAs(
        USER_B,
        `SET lock_timeout = '1s'; ${note(NEW_NOTE, USER_B)};
         UPDATE public.notes SET title = 'Edited' WHERE id = '${NOTE_B}'; DELETE FROM public.notes WHERE id = '${NOTE_B}'`,
      );
      await clearing.commit();
      expect(snapshot(USER_B).rows.notes).toMatchObject([{ id: NEW_NOTE }]);
      expect(snapshot().rows.notes).toEqual([]);
    });

    it("another account's unfinished write does not stop a clear", async () => {
      await openTransaction(USER_B, note(NEW_NOTE, USER_B));
      expect(clear(snapshot().fingerprint)).toBe("cleared");
    });

    it.each([
      ["edits a note", `UPDATE public.notes SET title = 'Edited' WHERE id = '${NOTE_A}'`],
      ["links a new note to a topic", `${note(NEW_NOTE, USER_A)};
        INSERT INTO public.topic_notes (user_id, topic_id, note_id) VALUES ('${USER_A}', '${TOPIC_A}', '${NEW_NOTE}')`],
      ["is clearing too", "SELECT pg_advisory_xact_lock(hashtextextended('research_clear:' || auth.uid()::text, 0))"],
    ])("a clear is busy when the owner's other device %s", async (_what, write) => {
      const before = snapshot();
      await openTransaction(USER_A, write);
      expect(clear(before.fingerprint)).toBe("busy");
      expect(snapshot()).toEqual(before);
    });

    it("a note the owner adds on another device meanwhile is kept", async () => {
      const backup = snapshot();
      const adding = await openTransaction(USER_A, note(NEW_NOTE, USER_A));
      expect(clear(backup.fingerprint)).toBe("cleared");
      await adding.commit();
      expect(snapshot().rows.notes).toMatchObject([{ id: NEW_NOTE }]);
    });
  });
});
