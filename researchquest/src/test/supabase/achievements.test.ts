import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ACHIEVEMENT_CATALOGUE } from "../../utils/achievements";
import {
  awardAchievement,
  PG17_AVAILABLE,
  resetUser,
  startReplica,
  USER_A,
  USER_B,
  type Replica,
} from "./pg17ReplicaHarness";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const sqlFile = (file: string) => readFileSync(path.join(repoRoot, "supabase", file), "utf8");
const MIGRATION = "migrations/1796913500_grant_achievements.sql";

type Granted = { badge_type: string; badge_title: string; badge_xp: number; total_xp: number; current_level: number };

describe("grant_achievements migration (static)", () => {
  const sql = sqlFile(MIGRATION);

  it("is a hardened SECURITY DEFINER RPC with a documented rollback", () => {
    expect(sql).toMatch(/SECURITY DEFINER\s+SET search_path = ''/);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.grant_achievements\(\) FROM PUBLIC;/);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.grant_achievements\(\) FROM anon;/);
    expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION public\.grant_achievements\(\) TO authenticated;/);
    expect(sql).toMatch(/--\s+DROP FUNCTION IF EXISTS public\.grant_achievements\(\);/);
    expect(sql).not.toMatch(/GRANT\s+(INSERT|UPDATE|DELETE|ALL)[^;]*research_achievements/i);
  });

  it("matches the client catalogue (types, titles, XP and version)", () => {
    const rows = [...sql.matchAll(/\('([a-z0-9_]+)', '([^']+)', '([^']+)', (\d+), /g)]
      .map(([, type, title, description, xp]) => ({ type, title, description, xp: Number(xp) }));
    expect(rows).toEqual(ACHIEVEMENT_CATALOGUE.map(({ type, title, description, xp }) => ({ type, title, description, xp })));
    expect(sql).toContain("Catalogue version: 2.");
  });
});

describe.skipIf(!PG17_AVAILABLE)("grant_achievements (disposable PostgreSQL 17)", () => {
  let replica: Replica;
  const granted = (uid: string): Granted[] => JSON.parse(replica.execAs(uid,
    "SELECT COALESCE(jsonb_agg(g ORDER BY g.badge_type), '[]'::jsonb) FROM public.grant_achievements() AS g",
  ).trim().split("\n").at(-1)!);
  const recorded = (uid: string) =>
    replica.exec(`SELECT achievement_type || ':' || xp_awarded FROM public.research_achievements
      WHERE user_id = '${uid}' ORDER BY achievement_type`).trim().split("\n").filter(Boolean);
  const totalXp = (uid: string) =>
    Number(replica.exec(`SELECT total_xp FROM public.user_profiles WHERE id = '${uid}'`).trim());
  const seed = (uid: string, table: string, n: number, columns: string, values: string) =>
    replica.exec(`INSERT INTO public.${table} (user_id, ${columns})
      SELECT '${uid}', ${values} FROM generate_series(1, ${n}) AS i`);

  beforeAll(() => {
    replica = startReplica();
    replica.exec(sqlFile("migrations/1764300000_create_focus_sessions.sql"));
    replica.exec(sqlFile(MIGRATION));
  }, 30_000);

  afterAll(() => replica?.stop());

  beforeEach(() => {
    for (const uid of [USER_A, USER_B]) {
      resetUser(replica, uid);
      replica.exec(`DELETE FROM public.focus_sessions WHERE user_id = '${uid}'`);
    }
  });

  it("denies anon, keeps direct client writes denied, and requires a profile", () => {
    expect(() => replica.execAs(null, "SELECT * FROM public.grant_achievements()")).toThrow(/permission denied/);
    expect(() => replica.exec("SET ROLE authenticated; SELECT * FROM public.grant_achievements()"))
      .toThrow(/permission denied/);
    expect(() => replica.execAs(USER_A, `INSERT INTO public.research_achievements (user_id, achievement_type, title)
      VALUES ('${USER_A}', 'first_note', 'x')`)).toThrow(/permission denied/i);
    replica.exec(`DELETE FROM public.user_profiles WHERE id = '${USER_A}'`);
    expect(() => granted(USER_A)).toThrow(/profile not found/);
    expect(recorded(USER_A)).toEqual([]);
  });

  it("grants a badge only once its threshold is reached", () => {
    expect(granted(USER_A)).toEqual([]);
    seed(USER_A, "notes", 9, "title", "'n' || i");
    seed(USER_A, "focus_sessions", 1, "duration_seconds", "25 * 60 - 1");
    seed(USER_A, "tasks", 1, "title, completed", "'open', false");
    seed(USER_A, "daily_logs", 29, "date", "DATE '2026-01-01' + i");
    replica.exec(`UPDATE public.user_profiles SET current_streak = 6 WHERE id = '${USER_A}'`);
    expect(granted(USER_A).map((row) => row.badge_type)).toEqual(["first_note"]);
    expect(recorded(USER_A)).toEqual(["first_note:20"]);
    seed(USER_A, "notes", 1, "title", "'tenth'");
    expect(granted(USER_A).map((row) => [row.badge_type, row.total_xp])).toEqual([["note_taker_10", 70]]);
    expect(totalXp(USER_A)).toBe(70);
  });

  it("grants each eligible badge once and credits its XP once when called twice", () => {
    seed(USER_A, "papers", 25, "title, key_insights", "'p' || i, CASE WHEN i <= 10 THEN ' insight ' ELSE '  ' END");
    seed(USER_A, "notes", 50, "title", "'n' || i");
    seed(USER_A, "tasks", 25, "title, completed", "'t' || i, true");
    seed(USER_A, "focus_sessions", 5, "duration_seconds", "25 * 60");
    seed(USER_A, "daily_logs", 30, "date", "DATE '2026-01-01' + i");
    replica.exec(`UPDATE public.user_profiles SET current_streak = 7 WHERE id = '${USER_A}'`);

    const first = granted(USER_A);
    const all = ACHIEVEMENT_CATALOGUE.reduce((sum, badge) => sum + badge.xp, 0);
    expect(first.map((row) => row.badge_type)).toEqual(ACHIEVEMENT_CATALOGUE.map((badge) => badge.type).sort());
    expect(first.every((row) => row.total_xp === all && row.current_level === Math.floor(all / 500) + 1)).toBe(true);
    expect(granted(USER_A)).toEqual([]);
    expect(recorded(USER_A)).toHaveLength(ACHIEVEMENT_CATALOGUE.length);
    expect(totalXp(USER_A)).toBe(all);
    expect(recorded(USER_B)).toEqual([]);
    expect(granted(USER_B)).toEqual([]);
  });

  it("does not re-credit a badge already awarded by award_achievement_xp", () => {
    seed(USER_A, "papers", 1, "title", "'p'");
    expect(awardAchievement(replica, USER_A, "first_paper").xp_credited).toBe(50);
    const rows = granted(USER_A);
    expect(rows).toEqual([]);
    expect(recorded(USER_A)).toEqual(["first_paper:50"]);
    expect(totalXp(USER_A)).toBe(50);
  });

  it("counts only the caller's own rows", () => {
    seed(USER_B, "notes", 10, "title", "'n' || i");
    seed(USER_B, "tasks", 1, "title, completed", "'t', true");
    seed(USER_B, "tasks", 1, "title, completed", "'open', false");
    expect(granted(USER_A)).toEqual([]);
    expect(granted(USER_B).map((row) => [row.badge_type, row.badge_xp])).toEqual([
      ["first_note", 20], ["first_task_done", 20], ["note_taker_10", 50],
    ]);
    expect(totalXp(USER_A)).toBe(0);
    expect(totalXp(USER_B)).toBe(90);
  });
});
