import { describe, expect, it } from "vitest";
import { PG17_AVAILABLE, startReplica, USER_A, USER_B } from "./pg17ReplicaHarness";

describe.skipIf(!PG17_AVAILABLE)("account deletion cascade on the PG17 replica", () => {
  it("removes one auth user and their research rows without touching the other owner", () => {
    const db = startReplica();
    try {
      for (const id of [USER_A, USER_B]) {
        db.exec(`
          INSERT INTO public.user_profiles (id) VALUES ('${id}') ON CONFLICT DO NOTHING;
          INSERT INTO public.notes (user_id, title) VALUES ('${id}', 'synthetic note');
          INSERT INTO public.papers (user_id, title) VALUES ('${id}', 'synthetic paper');
          INSERT INTO public.tasks (user_id, title) VALUES ('${id}', 'synthetic task');
          INSERT INTO public.ideas (user_id, title) VALUES ('${id}', 'synthetic idea');
        `);
      }

      db.exec(`DELETE FROM auth.users WHERE id = '${USER_A}';`);
      expect(db.exec("SELECT id FROM auth.users ORDER BY id").trim()).toBe(USER_B);
      expect(db.exec("SELECT id FROM public.user_profiles ORDER BY id").trim()).toBe(USER_B);
      for (const table of ["notes", "papers", "tasks", "ideas"]) {
        expect(db.exec(`SELECT user_id FROM public.${table} ORDER BY user_id`).trim()).toBe(USER_B);
      }
    } finally {
      db.stop();
    }
  });
});
