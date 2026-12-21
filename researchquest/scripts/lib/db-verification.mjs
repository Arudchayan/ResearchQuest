/**
 * Database preview verification result for the release receipt.
 *
 * status: "completed" (dry run ran and exited 0), "failed", or "skipped"
 * (no scoped credential / no linked config). A skipped run is never reported
 * as completed.
 */
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

export function migrationHead(migrationsDir) {
  if (!existsSync(migrationsDir)) return { count: 0, head: null };
  const versions = readdirSync(migrationsDir)
    .map((f) => /^(\d+)_.*\.sql$/.exec(f)?.[1])
    .filter(Boolean)
    .sort((a, b) => (a.length - b.length) || a.localeCompare(b));
  return { count: versions.length, head: versions.at(-1) ?? null };
}

/**
 * @param {object} o
 * @param {NodeJS.ProcessEnv} o.env
 * @param {string} o.repoRoot
 * @param {string} o.revision full commit SHA being verified
 * @param {string} [o.target] label of the project the credential points at
 * @param {(cmd: string, args: string[]) => {status: number|null}} o.run dry-run executor
 */
export function verifyDatabase({ env, repoRoot, revision, target = "linked-project", run }) {
  const base = {
    schema: 1,
    mode: "db-push-dry-run",
    target,
    revision,
    migrations: migrationHead(path.join(repoRoot, "supabase", "migrations")),
  };
  if (!env.SUPABASE_ACCESS_TOKEN) {
    return { ...base, status: "skipped", reason: "SUPABASE_ACCESS_TOKEN unset: the database dry run did NOT run (static migration order lint only)" };
  }
  if (!existsSync(path.join(repoRoot, "supabase", "config.toml"))) {
    return { ...base, status: "skipped", reason: "no supabase/config.toml: the database dry run did NOT run" };
  }
  const result = run("pnpm", ["exec", "supabase", "db", "push", "--dry-run"]);
  return result.status === 0
    ? { ...base, status: "completed", reason: "supabase db push --dry-run exited 0" }
    : { ...base, status: "failed", reason: `supabase db push --dry-run exited ${result.status ?? "abnormally"}` };
}

export function summaryLine(r) {
  const head = `Database verification: **${r.status.toUpperCase()}** (${r.mode}, target ${r.target}, revision ${r.revision.slice(0, 12)}, migration head ${r.migrations.head ?? "none"})`;
  return r.status === "completed" ? head : `${head} - ${r.reason}`;
}
