import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { PG17_AVAILABLE, startReplica, USER_A, USER_B } from "./pg17ReplicaHarness";

const migration = readFileSync(resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../supabase/migrations/1766000000_track_idea_task_promotions.sql",
), "utf8");
const idea = "33333333-3333-4333-8333-333333333333";

describe.skipIf(!PG17_AVAILABLE)("idea task promotion in PostgreSQL 17", () => {
  it("inserts once, rejects a cross-account association, and keeps the task when its idea is removed", () => {
    const db = startReplica();
    try {
      // The XP replica does not install the normal idea policies.
      // Mirror the owner-only rules from 1765100000 in this fixture only.
      db.exec(`
        CREATE POLICY "Promotion test: read own ideas" ON public.ideas
          FOR SELECT USING ((select auth.uid()) = user_id);
        CREATE POLICY "Promotion test: insert own ideas" ON public.ideas
          FOR INSERT WITH CHECK ((select auth.uid()) = user_id);
        CREATE POLICY "Promotion test: delete own ideas" ON public.ideas
          FOR DELETE USING ((select auth.uid()) = user_id);
      `);
      db.exec(migration);
      db.execAs(USER_A, `INSERT INTO public.ideas (id, user_id, title) VALUES ('${idea}', '${USER_A}', 'Idea');`);
      const promote = (user: string, title: string) => db.execAs(user, `
        INSERT INTO public.tasks (user_id, source_idea_id, title)
        VALUES ('${user}', '${idea}', '${title}')
        ON CONFLICT (user_id, source_idea_id) DO NOTHING;
      `);
      promote(USER_A, "First");
      promote(USER_A, "Repeat");
      expect(() => promote(USER_B, "Cross-account")).toThrow(/tasks_source_idea_owner_fkey/);
      const tasks = () => db.jsonAs<{ tasks: unknown }>(USER_A, `
        SELECT json_agg(json_build_object('title', title, 'source', source_idea_id)) AS tasks
        FROM public.tasks WHERE user_id = '${USER_A}'
      `).tasks;
      expect(tasks()).toEqual([{ title: "First", source: idea }]);
      db.execAs(USER_A, `DELETE FROM public.ideas WHERE id = '${idea}';`);
      expect(tasks()).toEqual([{ title: "First", source: null }]);
    } finally {
      db.stop();
    }
  }, 30_000);
});
