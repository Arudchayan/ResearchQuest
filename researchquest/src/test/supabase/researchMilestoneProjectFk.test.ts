import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PG17_AVAILABLE, startReplica, USER_A, USER_B, type Replica } from "./pg17ReplicaHarness";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const sqlFile = (file: string) => readFileSync(path.join(repoRoot, "supabase", file), "utf8");
const tables = ["research_projects", "research_milestones"] as const;

const PROJECT_A = "a0000000-0000-4000-8000-000000000001";
const PROJECT_A2 = "a0000000-0000-4000-8000-000000000002";
const PROJECT_B = "b0000000-0000-4000-8000-000000000001";
const LINKED = "a1000000-0000-4000-8000-000000000001";
const FOREIGN = "a1000000-0000-4000-8000-000000000002";
const DANGLING = "a1000000-0000-4000-8000-000000000003";
const KEPT = "a1000000-0000-4000-8000-000000000004";

describe.skipIf(!PG17_AVAILABLE)("research milestone project FK (disposable PostgreSQL 17)", () => {
  let db: Replica;
  const scalar = (sql: string) => db.exec(sql).trim().split("\n").filter(Boolean).at(-1) ?? "";
  const scalarAs = (uid: string, sql: string) => db.execAs(uid, sql).trim().split("\n").filter(Boolean).at(-1) ?? "";

  beforeAll(() => {
    db = startReplica();
    for (const table of tables) {
      db.exec(sqlFile(`tables/${table}.sql`));
      // Model the legacy owner policies (UPDATE without WITH CHECK).
      db.exec(`
        ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;
        CREATE POLICY fixture_select ON public.${table} FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
        CREATE POLICY fixture_insert ON public.${table} FOR INSERT TO authenticated WITH CHECK (user_id = (SELECT auth.uid()));
        CREATE POLICY fixture_delete ON public.${table} FOR DELETE TO authenticated USING (user_id = (SELECT auth.uid()));
      `);
    }
    db.exec(`
      CREATE POLICY "Users can update own projects" ON public.research_projects FOR UPDATE USING (auth.uid() = user_id);
      CREATE POLICY "Users can update own milestones" ON public.research_milestones FOR UPDATE USING (auth.uid() = user_id);
      INSERT INTO public.research_projects (id, user_id, name) VALUES
        ('${PROJECT_A}', '${USER_A}', 'Thesis'), ('${PROJECT_A2}', '${USER_A}', 'Grant'), ('${PROJECT_B}', '${USER_B}', 'Other');
      INSERT INTO public.research_milestones (id, user_id, project_id, title) VALUES
        ('${LINKED}', '${USER_A}', '${PROJECT_A}', 'Linked'),
        ('${FOREIGN}', '${USER_A}', '${PROJECT_B}', 'Points at another account'),
        ('${DANGLING}', '${USER_A}', '00000000-0000-4000-8000-0000000000ff', 'Missing parent'),
        ('${KEPT}', '${USER_A}', '${PROJECT_A2}', 'Other project');
    `);
    db.exec(sqlFile("migrations/1796912605_restore_project_backup_pair.sql"));
    db.exec(sqlFile("migrations/1796912606_research_milestone_project_fk.sql"));
  }, 30_000);

  afterAll(() => db?.stop());

  it("detaches legacy milestones with a missing or foreign parent without deleting them", () => {
    expect(scalar("SELECT count(*) FROM public.research_milestones")).toBe("4");
    expect(scalar(`SELECT string_agg(id::text || '=' || coalesce(project_id::text, 'null'), ',' ORDER BY id)
      FROM public.research_milestones`)).toBe(
      `${LINKED}=${PROJECT_A},${FOREIGN}=null,${DANGLING}=null,${KEPT}=${PROJECT_A2}`,
    );
    expect(scalar(`SELECT count(*) FROM pg_indexes WHERE indexname = 'idx_research_milestones_project_id'`)).toBe("1");
  });

  it("refuses to attach or move a milestone onto another account's project", () => {
    expect(() => db.execAs(USER_A, `INSERT INTO public.research_milestones (user_id, project_id, title)
      VALUES ('${USER_A}', '${PROJECT_B}', 'Hijack')`)).toThrow(/foreign key/);
    expect(() => db.execAs(USER_A, `UPDATE public.research_milestones SET project_id = '${PROJECT_B}'
      WHERE id = '${KEPT}'`)).toThrow(/foreign key/);
    expect(() => db.execAs(USER_A, `UPDATE public.research_projects SET user_id = '${USER_B}'
      WHERE id = '${PROJECT_A2}'`)).toThrow(/row-level security|foreign key/);
    expect(scalarAs(USER_B, `WITH gone AS (DELETE FROM public.research_projects WHERE id = '${PROJECT_A}' RETURNING 1)
      SELECT count(*) FROM gone`)).toBe("0");
    expect(scalarAs(USER_B, "SELECT count(*) FROM public.research_milestones")).toBe("0");
  });

  it("deletes a project's milestones with it and restores both through the backup pair", () => {
    const project = scalar(`SELECT row_to_json(p) FROM public.research_projects p WHERE id = '${PROJECT_A}'`);
    const milestones = scalar(`SELECT json_agg(m) FROM public.research_milestones m WHERE project_id = '${PROJECT_A}'`);
    expect(scalarAs(USER_A, `WITH gone AS (DELETE FROM public.research_projects WHERE id = '${PROJECT_A}' RETURNING 1)
      SELECT count(*) FROM gone`)).toBe("1");
    expect(scalar(`SELECT count(*) FROM public.research_milestones WHERE id = '${LINKED}'`)).toBe("0");
    expect(scalar("SELECT count(*) FROM public.research_milestones")).toBe("3");

    db.execAs(USER_A, `SELECT public.restore_project_backup_pair('${USER_A}',
      jsonb_build_array('${project}'::jsonb), '${milestones}'::jsonb)`);
    expect(scalar(`SELECT project_id FROM public.research_milestones WHERE id = '${LINKED}'`)).toBe(PROJECT_A);
  });
});
