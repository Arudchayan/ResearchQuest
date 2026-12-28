/**
 * Local Postgres 17 replica used by XP-integrity tests.
 *
 * Matches the 1765700000 replica recipe: master's table shapes, auth.uid()
 * stubbed from a session GUC, Supabase default privileges, then 1765700000
 * followed by 1765800000. Spawns an ephemeral initdb cluster. CI installs
 * PostgreSQL 17 so live cases run with 0 skipped.
 */
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(testDir, "..", "..", "..", "..");

export const USER_A = "11111111-1111-1111-1111-111111111111";
export const USER_B = "22222222-2222-2222-2222-222222222222";

const PG17_BIN_CANDIDATES = [
  "/usr/lib/postgresql/17/bin",
  "/usr/pgsql-17/bin",
  "/opt/homebrew/opt/postgresql@17/bin",
];

export function pg17BinDir(): string | null {
  for (const dir of PG17_BIN_CANDIDATES) {
    if (existsSync(path.join(dir, "initdb")) && existsSync(path.join(dir, "psql"))) {
      return dir;
    }
  }
  const which = spawnSync("which", ["initdb"], { encoding: "utf8" });
  if (which.status === 0) {
    const initdb = which.stdout.trim();
    const ver = spawnSync(initdb, ["--version"], { encoding: "utf8" });
    if ((ver.stdout || "").includes(" 17.")) {
      return path.dirname(initdb);
    }
  }
  return null;
}

export const PG17_AVAILABLE = pg17BinDir() !== null;

export interface Replica {
  exec: (sql: string) => string;
  execAsync: (sql: string) => Promise<string>;
  execAs: (uid: string | null, sql: string) => string;
  jsonAs: <T>(uid: string | null, sql: string) => T;
  stop: () => void;
}

const BOOTSTRAP_SQL = ["scratch-platform.sql", "scratch-bootstrap.sql"]
  .map((file) => readFileSync(path.join(repoRoot, "researchquest", "scripts", "lib", file), "utf8"))
  .join("\n");

export function startReplica(opts?: {
  through?: "1765700000" | "1765800000";
  seedBeforeMigrations?: (exec: Replica["exec"]) => void;
}): Replica {
  const bin = pg17BinDir();
  if (!bin) {
    throw new Error("PostgreSQL 17 binaries not found");
  }
  const root = mkdtempSync(path.join(tmpdir(), "rq-pg17-"));
  const dataDir = path.join(root, "data");
  const sockDir = path.join(root, "sock");
  const logFile = path.join(root, "pg.log");
  const initdb = path.join(bin, "initdb");
  const pgCtl = path.join(bin, "pg_ctl");
  const psql = path.join(bin, "psql");

  execFileSync("mkdir", ["-p", sockDir]);
  execFileSync(initdb, [
    "-D",
    dataDir,
    "--auth-local=trust",
    "--auth-host=trust",
    "--no-sync",
    "--locale=C",
    "--encoding=UTF8",
  ]);

  execFileSync(pgCtl, [
    "-D",
    dataDir,
    "-l",
    logFile,
    "-o",
    `-k ${sockDir} -c listen_addresses='' -c unix_socket_directories=${sockDir}`,
    "start",
    "-w",
  ]);

  const psqlArgs = [
    "-h",
    sockDir,
    "-d",
    "postgres",
    "-v",
    "ON_ERROR_STOP=1",
    "--no-psqlrc",
    "-q",
  ];

  const exec = (sql: string): string => {
    try {
      return execFileSync(psql, [...psqlArgs, "-t", "-A", "-c", sql], {
        encoding: "utf8",
        maxBuffer: 10 * 1024 * 1024,
      });
    } catch (error) {
      const err = error as { stderr?: string; stdout?: string; message?: string };
      const detail = `${err.stderr ?? ""}${err.stdout ?? ""}${err.message ?? ""}`;
      throw new Error(detail);
    }
  };

  const execAsync = (sql: string) => new Promise<string>((resolve, reject) => {
    execFile(psql, [...psqlArgs, "-t", "-A", "-c", sql], {
      encoding: "utf8",
      maxBuffer: 10 * 1024 * 1024,
      timeout: 15_000,
    }, (error, stdout, stderr) => {
      if (error) reject(new Error(stderr || error.message));
      else resolve(stdout);
    });
  });

  const applyFile = (file: string) => {
    execFileSync(psql, [...psqlArgs, "-f", file], {
      encoding: "utf8",
      maxBuffer: 10 * 1024 * 1024,
    });
  };

  const bootstrapFile = path.join(root, "bootstrap.sql");
  writeFileSync(bootstrapFile, BOOTSTRAP_SQL);
  applyFile(bootstrapFile);
  opts?.seedBeforeMigrations?.(exec);
  applyFile(path.join(repoRoot, "supabase/migrations/1765700000_reconcile_unapplied_master_delta.sql"));
  if ((opts?.through ?? "1765800000") === "1765800000") {
    applyFile(path.join(repoRoot, "supabase/migrations/1765800000_xp_integrity_hardening.sql"));
  }
  exec(`
    INSERT INTO auth.users (id) VALUES ('${USER_A}'), ('${USER_B}')
    ON CONFLICT (id) DO NOTHING;
  `);

  const execAs = (uid: string | null, sql: string): string => {
    const prelude =
      uid === null
        ? "RESET ROLE; SELECT set_config('app.uid', '', false); SET ROLE anon;"
        : `RESET ROLE; SELECT set_config('app.uid', '${uid}', false); SET ROLE authenticated;`;
    const body = sql.trim().endsWith(";") ? sql.trim() : `${sql.trim()};`;
    return exec(`${prelude}\n${body}\nRESET ROLE;`);
  };

  const jsonAs = <T>(uid: string | null, sql: string): T => {
    const raw = execAs(
      uid,
      `SELECT COALESCE((SELECT row_to_json(t) FROM (${sql}) AS t), 'null'::json)`,
    );
    const line = raw.trim().split("\n").filter(Boolean).at(-1) ?? "null";
    return JSON.parse(line) as T;
  };

  const stop = () => {
    try {
      execFileSync(pgCtl, ["-D", dataDir, "stop", "-m", "fast", "-w"]);
    } catch {
      /* cluster already gone */
    }
    rmSync(root, { recursive: true, force: true });
  };

  return { exec, execAsync, execAs, jsonAs, stop };
}

export type AwardRow = {
  total_xp: number;
  current_level: number;
  current_streak: number;
  longest_streak: number;
  last_activity_date: string | null;
  notes_count: number;
  papers_count: number;
  tasks_completed_count: number;
  papers_with_insights_count: number;
  streak_freeze_tokens: number;
  xp_credited: number;
  is_duplicate: boolean;
};

export type AchievementRow = {
  total_xp: number;
  current_level: number;
  xp_credited: number;
  is_duplicate: boolean;
};

export function awardXp(
  replica: Replica,
  uid: string,
  delta: number,
  action: string,
  opts?: {
    key?: string | null;
    entityId?: string;
    localDay?: string | null;
    duration?: number | null;
  },
): AwardRow {
  const key = opts?.key === undefined ? "NULL" : opts.key === null ? "NULL" : `'${opts.key}'`;
  const entity = opts?.entityId ?? "";
  const day = opts?.localDay === undefined || opts.localDay === null ? "NULL" : `'${opts.localDay}'::date`;
  const dur = opts?.duration === undefined || opts.duration === null ? "NULL" : String(opts.duration);
  return replica.jsonAs<AwardRow>(
    uid,
    `SELECT * FROM public.award_xp('${uid}'::uuid, ${delta}, ${key}, '${action}', '${entity}', ${day}, ${dur})`,
  );
}

export function awardAchievement(
  replica: Replica,
  uid: string,
  type: string,
  xp = 500,
): AchievementRow {
  return replica.jsonAs<AchievementRow>(
    uid,
    `SELECT * FROM public.award_achievement_xp('${type}', ${xp}, 'x', 'y')`,
  );
}

export function resetUser(replica: Replica, uid: string): void {
  replica.exec(`
    DELETE FROM public.xp_events WHERE user_id = '${uid}';
    DELETE FROM public.daily_logs WHERE user_id = '${uid}';
    DELETE FROM public.notes WHERE user_id = '${uid}';
    DELETE FROM public.papers WHERE user_id = '${uid}';
    DELETE FROM public.tasks WHERE user_id = '${uid}';
    DELETE FROM public.research_achievements WHERE user_id = '${uid}';
    DELETE FROM public.user_profiles WHERE id = '${uid}';
    INSERT INTO public.user_profiles (id, total_xp, current_level, current_streak, longest_streak)
    VALUES ('${uid}', 0, 1, 0, 0)
    ON CONFLICT (id) DO UPDATE SET
      total_xp = 0, current_level = 1, current_streak = 0, longest_streak = 0,
      last_activity_date = NULL, streak_freeze_tokens = 0, rest_days = 0,
      notes_count = 0, papers_count = 0, tasks_completed_count = 0,
      papers_with_insights_count = 0;
  `);
  replica.exec(`
    DO $tz$
    BEGIN
      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'user_profiles'
          AND column_name = 'streak_tz_lo_min'
      ) THEN
        EXECUTE format(
          'UPDATE public.user_profiles SET rest_days = 0, streak_pending_date = NULL, streak_tz_lo_min = NULL, streak_tz_hi_min = NULL, streak_tz_set_at = NULL, streak_credit_at = NULL, streak_inc_at = NULL, streak_prev_inc_at = NULL WHERE id = %L',
          '${uid}'
        );
      END IF;
    END
    $tz$;
  `);
}

/** Inclusive YYYY-MM-DD plus N calendar days in UTC. */
export function addDays(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/**
 * UTC instant for a local civil datetime at an east-positive UTC offset
 * in minutes. Example: 2026-06-10 22:00 at UTC+2 → 2026-06-10T20:00:00.000Z.
 */
export function utcIsoFromLocal(
  date: string,
  hour: number,
  offsetMin: number,
  minute = 0,
): string {
  const [year, month, day] = date.split("-").map(Number);
  const ms = Date.UTC(year, month - 1, day, hour, minute, 0) - offsetMin * 60 * 1000;
  return new Date(ms).toISOString();
}

export function setXpNow(replica: Replica, iso: string): void {
  const ts = new Date(iso).toISOString().replace("T", " ").replace("Z", "+00");
  replica.exec(`
    CREATE OR REPLACE FUNCTION public.xp_server_now()
    RETURNS timestamptz
    LANGUAGE sql
    VOLATILE
    SET search_path = ''
    AS $fn$ SELECT TIMESTAMPTZ '${ts}'; $fn$;
    REVOKE ALL ON FUNCTION public.xp_server_now() FROM PUBLIC;
    REVOKE ALL ON FUNCTION public.xp_server_now() FROM anon;
    REVOKE ALL ON FUNCTION public.xp_server_now() FROM authenticated;
    REVOKE ALL ON FUNCTION public.xp_server_now() FROM service_role;
  `);
}

export function resetXpNow(replica: Replica): void {
  replica.exec(`
    CREATE OR REPLACE FUNCTION public.xp_server_now()
    RETURNS timestamptz
    LANGUAGE sql
    VOLATILE
    SET search_path = ''
    AS $fn$ SELECT clock_timestamp(); $fn$;
    REVOKE ALL ON FUNCTION public.xp_server_now() FROM PUBLIC;
    REVOKE ALL ON FUNCTION public.xp_server_now() FROM anon;
    REVOKE ALL ON FUNCTION public.xp_server_now() FROM authenticated;
    REVOKE ALL ON FUNCTION public.xp_server_now() FROM service_role;
  `);
}
