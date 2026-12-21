/**
 * Ephemeral local PostgreSQL cluster for schema-operations tooling.
 *
 * No network, no Supabase project: spawns `initdb` into a temp dir, listens on
 * a unix socket only, and tears everything down on `stop()`. Prefers PG17
 * (what CI installs) but accepts any installed major so the tooling can be
 * exercised on developer machines; set RQ_PG_BIN to force a bin directory.
 */
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  chownSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const BOOTSTRAP_FILE = path.join(here, "scratch-bootstrap.sql");
export const REPO_ROOT = path.resolve(here, "..", "..", "..");
export const TABLES_DIR = path.join(REPO_ROOT, "supabase", "tables");
export const MIGRATIONS_DIR = path.join(REPO_ROOT, "supabase", "migrations");

/** @returns {string | null} directory holding initdb/pg_ctl/psql */
export function findPgBin() {
  const candidates = [];
  if (process.env.RQ_PG_BIN) candidates.push(process.env.RQ_PG_BIN);
  candidates.push(
    "/usr/lib/postgresql/17/bin",
    "/usr/pgsql-17/bin",
    "/opt/homebrew/opt/postgresql@17/bin",
  );
  const root = "/usr/lib/postgresql";
  if (existsSync(root)) {
    const majors = readdirSync(root)
      .filter((d) => /^\d+$/.test(d))
      .sort((a, b) => Number(b) - Number(a));
    for (const major of majors) candidates.push(path.join(root, major, "bin"));
  }
  for (const dir of candidates) {
    if (existsSync(path.join(dir, "initdb")) && existsSync(path.join(dir, "psql"))) {
      return dir;
    }
  }
  const which = spawnSync("which", ["initdb"], { encoding: "utf8" });
  if (which.status === 0 && which.stdout.trim()) return path.dirname(which.stdout.trim());
  return null;
}

export const PG_AVAILABLE = findPgBin() !== null;

/**
 * @typedef {object} Scratch
 * @property {(sql: string) => string} exec  run SQL, return tuples-only output
 * @property {(file: string) => void} applyFile  run a .sql file (ON_ERROR_STOP)
 * @property {(sql: string) => void} execFile  run a multi-statement SQL string
 * @property {(args: string[]) => string} psqlRaw
 * @property {(db: string) => { exec: (sql: string) => string; applyFile: (file: string) => void; execFile: (sql: string) => void }} forDatabase
 * @property {string} socketDir
 * @property {string} binDir
 * @property {() => void} stop
 */

/**
 * @param {{ bootstrap?: boolean }} [opts]
 * @returns {Scratch}
 */
export function startScratch(opts = {}) {
  const bin = findPgBin();
  if (!bin) throw new Error("PostgreSQL binaries not found (set RQ_PG_BIN)");
  const root = mkdtempSync(path.join(tmpdir(), "rq-scratch-"));
  // initdb/postgres refuse to run as root (some sandboxes): drop to the
  // `postgres` account for the server. initdb names the superuser after the OS
  // account (e.g. `runner` on CI), so the role we connect as is set explicitly.
  const asRoot = typeof process.getuid === "function" && process.getuid() === 0;
  const server = (cmd, args, extra = {}) =>
    asRoot
      ? execFileSync("runuser", ["-u", "postgres", "--", cmd, ...args], extra)
      : execFileSync(cmd, args, extra);
  if (asRoot) {
    const { uid, gid } = postgresIds();
    chownSync(root, uid, gid);
    chmodSync(root, 0o755);
  }
  const dataDir = path.join(root, "data");
  const sockDir = path.join(root, "sock");
  mkdirSync(sockDir, { recursive: true });
  const pgCtl = path.join(bin, "pg_ctl");
  const psql = path.join(bin, "psql");
  if (asRoot) chmodSync(sockDir, 0o777);
  server(
    path.join(bin, "initdb"),
    ["-D", dataDir, "--username=postgres", "--auth-local=trust", "--auth-host=trust", "--no-sync", "--locale=C", "--encoding=UTF8"],
    { stdio: "ignore" },
  );
  server(
    pgCtl,
    [
      "-D", dataDir, "-l", path.join(root, "pg.log"),
      "-o", `-k ${sockDir} -c listen_addresses='' -c unix_socket_directories=${sockDir}`,
      "start", "-w",
    ],
    { stdio: "ignore" },
  );
  const base = (db) => ["-h", sockDir, "-U", "postgres", "-d", db, "-v", "ON_ERROR_STOP=1", "--no-psqlrc", "-q"];
  const run = (args, input, db = "postgres") => {
    try {
      return execFileSync(psql, [...base(db), ...args], {
        encoding: "utf8",
        input,
        maxBuffer: 32 * 1024 * 1024,
        stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
      });
    } catch (error) {
      const err = /** @type {{ stderr?: string; stdout?: string; message?: string }} */ (error);
      throw new Error(`${err.stderr ?? ""}${err.stdout ?? ""}${err.message ?? ""}`);
    }
  };
  const scratch = {
    exec: (sql) => run(["-t", "-A", "-c", sql]),
    // Stream through stdin so the server account never needs to read the file.
    applyFile: (file) => void run(["-f", "-"], readFileSync(file, "utf8")),
    execFile: (sql) => void run(["-f", "-"], sql),
    psqlRaw: (args) => run(args),
    socketDir: sockDir,
    /** A view of another database in the same cluster with the same helpers. */
    forDatabase: (db) => ({
      exec: (sql) => run(["-t", "-A", "-c", sql], undefined, db),
      applyFile: (file) => void run(["-f", "-"], readFileSync(file, "utf8"), db),
      execFile: (sql) => void run(["-f", "-"], sql, db),
    }),
    binDir: bin,
    stop: () => {
      try {
        server(pgCtl, ["-D", dataDir, "stop", "-m", "fast", "-w"], { stdio: "ignore" });
      } catch {
        /* already stopped */
      }
      rmSync(root, { recursive: true, force: true });
    },
  };
  try {
    if (opts.bootstrap !== false) scratch.applyFile(BOOTSTRAP_FILE);
  } catch (error) {
    scratch.stop();
    throw error;
  }
  return scratch;
}

function postgresIds() {
  const [, , uid, gid] = readFileSync("/etc/passwd", "utf8")
    .split("\n")
    .map((l) => l.split(":"))
    .find((f) => f[0] === "postgres") ?? [];
  return { uid: Number(uid), gid: Number(gid) };
}

/** Sorted migration filenames (repository order). */
export function repoMigrationFiles(dir = MIGRATIONS_DIR) {
  return readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
}

export function readText(file) {
  return readFileSync(file, "utf8");
}

/**
 * Baseline step: create the app tables the bootstrap lacks (research_*,
 * topic_*, links, ...) from supabase/tables/*.sql, the repo's snapshot of the
 * base schema that was created live and has no migration file. Dependency
 * order is resolved by retrying until nothing more applies.
 *
 * @param {Scratch} scratch
 * @returns {string[]} created table names
 */
export function applyTableSnapshots(scratch, tablesDir = TABLES_DIR) {
  const files = readdirSync(tablesDir).filter((f) => f.endsWith(".sql")).sort();
  const nameOf = (f) => f.replace(/\.sql$/, "");
  const created = [];
  let left = files.filter(
    (f) => scratch.exec(`SELECT to_regclass('public.${nameOf(f)}') IS NOT NULL`).trim() !== "t",
  );
  while (left.length > 0) {
    const next = [];
    for (const file of left) {
      try {
        scratch.applyFile(path.join(tablesDir, file));
        created.push(nameOf(file));
      } catch {
        next.push(file);
      }
    }
    if (next.length === left.length) {
      throw new Error(`could not apply table snapshots: ${next.join(", ")}`);
    }
    left = next;
  }
  return created;
}

/**
 * Post-replay step: add any column declared in supabase/tables/*.sql that the
 * replayed schema still lacks (columns created by pre-1765500000 live-only
 * history, e.g. tasks.due_date). Run AFTER replay so it never collides with
 * a replayed ADD COLUMN, and so the contract projection is not narrower than
 * the declared base shapes.
 *
 * `skipColumns` names columns a replayed migration dropped or renamed, so the
 * fill cannot resurrect them (see `droppedColumns`).
 *
 * @param {Scratch} scratch
 * @returns {string[]} "table.column" names added
 */
export function fillSnapshotColumns(scratch, tablesDir = TABLES_DIR, opts = {}) {
  const skipColumns = opts.skipColumns ?? new Set();
  const files = readdirSync(tablesDir).filter((f) => f.endsWith(".sql")).sort();
  const exists = (name) =>
    scratch.exec(`SELECT to_regclass('public.${name}') IS NOT NULL`).trim() === "t";
  // Column fill for pre-existing tables: build the snapshot shape in a
  // throwaway schema and copy over missing columns.
  const existing = files;
  const addedColumns = [];
  if (existing.length > 0) {
    scratch.execFile("DROP SCHEMA IF EXISTS rq_snap CASCADE; CREATE SCHEMA rq_snap;");
    scratch.execFile("SET search_path = rq_snap, public;");
    // Each file is applied with the throwaway schema first on the search path.
    let left = existing;
    while (left.length > 0) {
      const next = [];
      for (const file of left) {
        try {
          scratch.execFile(
            `SET search_path = rq_snap, public;\n${readFileSync(path.join(tablesDir, file), "utf8")}`,
          );
        } catch {
          next.push(file);
        }
      }
      if (next.length === left.length) break;
      left = next;
    }
    const missing = scratch
      .exec(`
        SELECT format('%I|%I|%s|%s|%s', s.relname, a.attname,
               format_type(a.atttypid, a.atttypmod),
               CASE WHEN a.attnotnull AND d.adbin IS NOT NULL THEN 'NOT NULL' ELSE '' END,
               COALESCE(pg_get_expr(d.adbin, d.adrelid), ''))
        FROM pg_attribute a
        JOIN pg_class s ON s.oid = a.attrelid
        JOIN pg_namespace sn ON sn.oid = s.relnamespace AND sn.nspname = 'rq_snap'
        LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
        WHERE s.relkind = 'r' AND a.attnum > 0 AND NOT a.attisdropped
        ORDER BY s.relname, a.attnum`)
      .split("\n")
      .filter(Boolean);
    for (const line of missing) {
      const [table, column, type, notNull, def] = line.split("|");
      if (!exists(table)) continue;
      const has = scratch
        .exec(
          `SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='${table}' AND column_name='${column}')`,
        )
        .trim();
      if (has === "t" || skipColumns.has(column)) continue;
      scratch.execFile(
        `ALTER TABLE public."${table}" ADD COLUMN "${column}" ${type}${def ? ` DEFAULT ${def}` : ""}${notNull ? " NOT NULL" : ""};`,
      );
      addedColumns.push(`${table}.${column}`);
    }
    scratch.execFile("DROP SCHEMA rq_snap CASCADE;");
  }
  return addedColumns;
}

/** Last ERROR line from psql output (NOTICEs precede it). */
export function lastErrorLine(message) {
  const lines = String(message).split("\n").filter((l) => /ERROR:/.test(l));
  return (lines.at(-1) ?? String(message).split("\n")[0]).trim();
}

/**
 * Column names dropped or renamed away by the given migration files, so the
 * snapshot fill cannot mask a destructive change.
 * @param {string[]} files absolute paths
 */
export function droppedColumns(files) {
  const out = new Set();
  for (const f of files) {
    const text = readFileSync(f, "utf8");
    for (const m of text.matchAll(/DROP\s+COLUMN\s+(?:IF\s+EXISTS\s+)?"?([a-z_0-9]+)"?/gi)) out.add(m[1].toLowerCase());
    for (const m of text.matchAll(/RENAME\s+(?:COLUMN\s+)?"?([a-z_0-9]+)"?\s+TO\s/gi)) out.add(m[1].toLowerCase());
  }
  return out;
}
