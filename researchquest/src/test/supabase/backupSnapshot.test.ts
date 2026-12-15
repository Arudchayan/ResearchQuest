import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PG17_AVAILABLE, startReplica, USER_A, USER_B, type Replica } from "./pg17ReplicaHarness";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const sqlFile = (file: string) => readFileSync(path.join(repoRoot, "supabase", file), "utf8");
const snapshotQuery = "SELECT public.read_backup_snapshot() AS snapshot";
const projectSnapshotQuery = "SELECT public.read_backup_snapshot_with_projects() AS snapshot";
const projectTables = ["research_projects", "research_milestones"] as const;
const junctions = ["topic_notes", "topic_papers", "topic_ideas"] as const;

type Row = { id: string; user_id: string; title?: string; completed?: boolean };
type Snapshot = {
  user: Record<string, unknown> | null;
  notes: Row[];
  papers: Row[];
  ideas: Row[];
  tasks: Row[];
  topics: Row[];
  topicNotes: Row[];
  topicPapers: Row[];
  topicIdeas: Row[];
  topicQuests: Row[];
};

describe.skipIf(!PG17_AVAILABLE)("backup snapshot (disposable PostgreSQL 17)", () => {
  let replica: Replica;
  const read = (uid: string) => replica.jsonAs<{ snapshot: Snapshot }>(uid, snapshotQuery).snapshot;

  beforeAll(() => {
    replica = startReplica();
    for (const table of [...junctions, ...projectTables]) replica.exec(sqlFile(`tables/${table}.sql`));
    // The shared XP replica does not recreate the legacy owner policies for
    // all these tables. Model their owner-select path in this fixture only.
    for (const table of [...junctions, ...projectTables, "ideas", "topics", "topic_quests"]) {
      replica.exec(`
        ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;
        CREATE POLICY fixture_owner ON public.${table} FOR SELECT TO authenticated
          USING (user_id = (SELECT auth.uid()));
      `);
    }
    replica.exec(sqlFile("migrations/1765900000_read_backup_snapshot.sql"));
    replica.exec(sqlFile("migrations/1796912604_read_backup_snapshot_with_projects.sql"));
    for (const table of projectTables) {
      replica.exec(`
        CREATE POLICY fixture_insert ON public.${table} FOR INSERT TO authenticated
          WITH CHECK (user_id = (SELECT auth.uid()));
        CREATE POLICY fixture_update ON public.${table} FOR UPDATE TO authenticated
          USING (user_id = (SELECT auth.uid()));
      `);
    }
    replica.exec(sqlFile("migrations/1796912605_restore_project_backup_pair.sql"));
  }, 30_000);

  afterAll(() => replica?.stop());

  it("allows only an authenticated identity and returns no fabricated rows", () => {
    expect(() => replica.execAs(null, snapshotQuery)).toThrow(/permission denied/);
    expect(() => replica.exec(`SET ROLE service_role; ${snapshotQuery}`)).toThrow(/permission denied/);
    expect(() => replica.exec(`SET ROLE authenticated; ${snapshotQuery}`)).toThrow(/Sign in/);

    const empty = read("33333333-3333-3333-3333-333333333333");
    expect(empty).toEqual({
      user: null,
      notes: [], papers: [], ideas: [], tasks: [], topics: [],
      topicNotes: [], topicPapers: [], topicIdeas: [], topicQuests: [],
    });
  });

  it("adds both collections for the caller without changing the legacy backup or its permissions", () => {
    const versionedRead = (uid: string) => replica.jsonAs<{
      snapshot: Snapshot & { researchProjects: Row[]; researchMilestones: Row[] };
    }>(uid, projectSnapshotQuery).snapshot;

    expect(() => replica.execAs(null, projectSnapshotQuery)).toThrow(/permission denied/);
    expect(() => replica.exec(`SET ROLE service_role; ${projectSnapshotQuery}`)).toThrow(/permission denied/);
    expect(() => replica.exec(`SET ROLE authenticated; ${projectSnapshotQuery}`)).toThrow(/Sign in/);
    const empty = versionedRead(USER_A);
    expect(empty.researchProjects).toEqual([]);
    expect(empty.researchMilestones).toEqual([]);
    replica.exec(`
      INSERT INTO public.research_projects(id, user_id, name) VALUES
        (md5('a-project')::uuid, '${USER_A}', 'A project'),
        (md5('b-project')::uuid, '${USER_B}', 'B project');
      INSERT INTO public.research_milestones(user_id, project_id, title, completed) VALUES
        ('${USER_A}', md5('a-project')::uuid, 'Complete', true),
        ('${USER_A}', md5('a-project')::uuid, 'Pending', false),
        ('${USER_A}', NULL, 'Legacy unlinked', false),
        ('${USER_B}', md5('b-project')::uuid, 'Foreign', true);
    `);
    const { researchProjects, researchMilestones, ...legacy } = versionedRead(USER_A);
    expect(legacy).toEqual(read(USER_A));
    expect(researchProjects).toEqual([expect.objectContaining({ user_id: USER_A, name: "A project" })]);
    const projectId = researchProjects[0].id;
    expect(researchMilestones).toHaveLength(3);
    expect(researchMilestones).toEqual(expect.arrayContaining([
      expect.objectContaining({ user_id: USER_A, project_id: projectId, title: "Complete", completed: true }),
      expect.objectContaining({ user_id: USER_A, project_id: projectId, title: "Pending", completed: false }),
      expect.objectContaining({ user_id: USER_A, project_id: null, title: "Legacy unlinked" }),
    ]));
    expect(versionedRead(USER_B).researchMilestones).toEqual([expect.objectContaining({ user_id: USER_B, title: "Foreign" })]);
  });

  it("returns every owned row beyond a page, all junctions, and only the app profile fields", () => {
    replica.exec(`
      INSERT INTO public.user_profiles(id, username) VALUES
        ('${USER_A}', 'Snapshot A'), ('${USER_B}', 'Snapshot B')
        ON CONFLICT (id) DO UPDATE SET username = EXCLUDED.username;
      INSERT INTO public.notes(id, user_id, title)
        SELECT md5('snapshot-a-' || i)::uuid, '${USER_A}', 'Note ' || i
        FROM generate_series(1, 1001) AS i;
      INSERT INTO public.notes(id, user_id, title)
        VALUES (md5('snapshot-b-1')::uuid, '${USER_B}', 'B note');
      INSERT INTO public.papers(id, user_id, title) VALUES
        (md5('paper-a')::uuid, '${USER_A}', 'A paper'), (md5('paper-b')::uuid, '${USER_B}', 'B paper');
      INSERT INTO public.ideas(id, user_id, title) VALUES
        (md5('idea-a')::uuid, '${USER_A}', 'A idea'), (md5('idea-b')::uuid, '${USER_B}', 'B idea');
      INSERT INTO public.tasks(id, user_id, title) VALUES
        (md5('task-a')::uuid, '${USER_A}', 'A task'), (md5('task-b')::uuid, '${USER_B}', 'B task');
      INSERT INTO public.topics(id, user_id, name) VALUES
        (md5('topic-a')::uuid, '${USER_A}', 'A topic'), (md5('topic-b')::uuid, '${USER_B}', 'B topic');
      INSERT INTO public.topic_quests(user_id, topic_id) VALUES
        ('${USER_A}', md5('topic-a')::uuid), ('${USER_B}', md5('topic-b')::uuid);
      INSERT INTO public.topic_notes(user_id, topic_id, note_id) VALUES
        ('${USER_A}', md5('topic-a')::uuid, md5('snapshot-a-1')::uuid),
        ('${USER_B}', md5('topic-b')::uuid, md5('snapshot-b-1')::uuid);
      INSERT INTO public.topic_papers(user_id, topic_id, paper_id) VALUES
        ('${USER_A}', md5('topic-a')::uuid, md5('paper-a')::uuid),
        ('${USER_B}', md5('topic-b')::uuid, md5('paper-b')::uuid);
      INSERT INTO public.topic_ideas(user_id, topic_id, idea_id) VALUES
        ('${USER_A}', md5('topic-a')::uuid, md5('idea-a')::uuid),
        ('${USER_B}', md5('topic-b')::uuid, md5('idea-b')::uuid);
    `);
    const a = read(USER_A);
    const b = read(USER_B);
    expect(a.notes).toHaveLength(1001);
    expect(new Set(a.notes.map(({ id }) => id)).size).toBe(1001);
    expect(a.notes.some(({ title }) => title === "Note 1001")).toBe(true);
    for (const key of ["papers", "ideas", "tasks", "topics", "topicNotes", "topicPapers", "topicIdeas", "topicQuests"] as const) {
      expect(a[key]).toEqual([expect.objectContaining({ user_id: USER_A })]);
      expect(b[key]).toEqual([expect.objectContaining({ user_id: USER_B })]);
    }
    expect(b.notes).toEqual([expect.objectContaining({ user_id: USER_B, title: "B note" })]);
    expect(a.user).toMatchObject({ id: USER_A, username: "Snapshot A" });
    expect(b.user).toMatchObject({ id: USER_B, username: "Snapshot B" });
    expect(a.user).not.toHaveProperty("streak_credit_at");
  });

  it("keeps the before-state when another session commits while the read is waiting", async () => {
    replica.exec(`
      INSERT INTO public.notes(id, user_id, title)
        VALUES (md5('snapshot-race-note')::uuid, '${USER_A}', 'Before commit');
      INSERT INTO public.tasks(id, user_id, title, completed)
        VALUES (md5('snapshot-race-task')::uuid, '${USER_A}', 'Snapshot task', false);
      INSERT INTO public.topics(id, user_id, name)
        VALUES (md5('snapshot-race-topic')::uuid, '${USER_A}', 'Snapshot topic');

      -- Test-only barrier inside the notes scan. It runs after the reader
      -- has acquired its READ COMMITTED statement snapshot.
      CREATE FUNCTION public.fixture_wait_for_snapshot() RETURNS boolean
      LANGUAGE plpgsql AS $$
      BEGIN
        PERFORM pg_advisory_xact_lock(1477);
        RETURN true;
      END;
      $$;
      CREATE POLICY snapshot_barrier ON public.notes AS RESTRICTIVE FOR SELECT TO authenticated
        USING (CASE WHEN id = md5('snapshot-race-note')::uuid
          THEN public.fixture_wait_for_snapshot() ELSE true END);
    `);
    const writer = replica.execAsync(`
      BEGIN;
      SELECT pg_advisory_xact_lock(1477);
      UPDATE public.notes SET title = 'After commit' WHERE id = md5('snapshot-race-note')::uuid;
      UPDATE public.tasks SET completed = true WHERE id = md5('snapshot-race-task')::uuid;
      INSERT INTO public.topic_notes(user_id, topic_id, note_id)
        VALUES ('${USER_A}', md5('snapshot-race-topic')::uuid, md5('snapshot-race-note')::uuid);
      DO $$
      DECLARE stop_at timestamptz := clock_timestamp() + interval '8 seconds';
      BEGIN
        LOOP
          EXIT WHEN EXISTS (SELECT FROM pg_locks
            WHERE locktype = 'advisory' AND classid = 0 AND objid = 1477 AND objsubid = 1 AND NOT granted);
          IF clock_timestamp() > stop_at THEN
            RAISE EXCEPTION 'Reader never reached the database barrier';
          END IF;
          PERFORM pg_sleep(0.02);
        END LOOP;
      END; $$;
      COMMIT;
    `);
    const outcome = writer.then(() => null, (error: unknown) => error);
    try {
      let writerHasLock = false;
      for (let tries = 0; tries < 100 && !writerHasLock; tries += 1) {
        writerHasLock = replica.exec(`SELECT EXISTS (SELECT FROM pg_locks
          WHERE locktype = 'advisory' AND classid = 0 AND objid = 1477 AND objsubid = 1 AND granted)`).trim() === "t";
        if (!writerHasLock) await new Promise((resolve) => setTimeout(resolve, 20));
      }
      expect(writerHasLock).toBe(true);
      const before = read(USER_A);
      expect(await outcome).toBeNull();

      const [noteId, taskId, topicId] = replica.exec(
        "SELECT md5('snapshot-race-note')::uuid, md5('snapshot-race-task')::uuid, md5('snapshot-race-topic')::uuid",
      ).trim().split("|");
      expect(before.notes.find(({ id }) => id === noteId)?.title).toBe("Before commit");
      expect(before.tasks.find(({ id }) => id === taskId)?.completed).toBe(false);
      expect(before.topicNotes).not.toContainEqual(expect.objectContaining({ topic_id: topicId }));
      const after = read(USER_A);
      expect(after.notes.find(({ id }) => id === noteId)?.title).toBe("After commit");
      expect(after.tasks.find(({ id }) => id === taskId)?.completed).toBe(true);
      expect(after.topicNotes).toContainEqual(expect.objectContaining({ topic_id: topicId, note_id: noteId }));
    } finally {
      await outcome;
    }
  }, 20_000);
  it("restores project links atomically under the destination owner and makes retry a no-op", () => {
    type ProjectSnapshot = {
      user: { total_xp: number } | null;
      researchProjects: Array<Row & { name: string }>;
      researchMilestones: Array<Row & { project_id: string | null }>;
    };
    const snapshot = (id: string) =>
      replica.jsonAs<{ snapshot: ProjectSnapshot }>(id, projectSnapshotQuery).snapshot;
    replica.exec(`
      INSERT INTO public.research_projects(id, user_id, name)
        VALUES (md5('restore-source-project')::uuid, '${USER_A}', 'Restore fixture project');
      INSERT INTO public.research_milestones(user_id, project_id, title, completed) VALUES
        ('${USER_A}', md5('restore-source-project')::uuid, 'Restore fixture complete', true),
        ('${USER_A}', md5('restore-source-project')::uuid, 'Restore fixture pending', false),
        ('${USER_A}', NULL, 'Restore fixture unlinked', false);
    `);
    const a = snapshot(USER_A);
    const fixtureProjects = a.researchProjects.filter(({ name }) => name === "Restore fixture project");
    const fixtureMilestones = a.researchMilestones.filter(({ title }) => title?.startsWith("Restore fixture "));
    expect(fixtureProjects).toHaveLength(1);
    expect(fixtureMilestones).toHaveLength(3);
    const before = snapshot(USER_B);
    const payload = (value: unknown) => `'${JSON.stringify(value).replaceAll("'", "''")}'::jsonb`;
    const restoreQuery = (source: string, projects = fixtureProjects, milestones = fixtureMilestones) =>
      `SELECT public.restore_project_backup_pair('${source}', ${payload(projects)}, ${payload(milestones)}) AS receipt`;
    expect(() => replica.execAs(null, restoreQuery(USER_A))).toThrow(/permission denied/);
    expect(() => replica.execAs(USER_B, restoreQuery(USER_A, fixtureProjects, [
      { ...fixtureMilestones[0], project_id: USER_A },
    ]))).toThrow(/missing milestone parent/);
    expect(snapshot(USER_B)).toEqual(before);

    const restore = () => replica.jsonAs<{ receipt: Record<string, number> }>(USER_B, restoreQuery(USER_A)).receipt;
    expect(restore()).toEqual({ projectsImported: 1, milestonesImported: 3, projectsSkipped: 0, milestonesSkipped: 0 });
    const after = snapshot(USER_B);
    const project = after.researchProjects.find(({ name }) => name === "Restore fixture project")!;
    expect(project.id).not.toBe(fixtureProjects[0].id);
    expect(after.researchMilestones).toEqual(expect.arrayContaining([
      expect.objectContaining({ user_id: USER_B, project_id: project.id, title: "Restore fixture complete", completed: true }),
      expect.objectContaining({ user_id: USER_B, project_id: project.id, title: "Restore fixture pending", completed: false }),
      expect.objectContaining({ user_id: USER_B, project_id: null, title: "Restore fixture unlinked" }),
    ]));
    expect(after.user).toEqual(before.user);
    expect(snapshot(USER_A)).toEqual(a);
    expect(restore()).toEqual({ projectsImported: 0, milestonesImported: 0, projectsSkipped: 1, milestonesSkipped: 3 });

    const fresh = { ...project, id: "88888888-8888-8888-8888-888888888888" };
    const conflict = { ...after.researchMilestones.find((row) => row.title === "Restore fixture complete")!, project_id: fresh.id };
    expect(() => replica.execAs(USER_B, restoreQuery(USER_B, [fresh], [conflict]))).toThrow(/relationship could not be restored/);
    expect(snapshot(USER_B)).toEqual(after);
  });

});
