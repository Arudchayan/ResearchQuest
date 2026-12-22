/**
 * Local restore drill (#1065): dump a seeded scratch database, restore it into
 * a clean second database, then time and verify what a project-level recovery
 * must prove: schema contract validated, a disposable identity can read its
 * seeded workspace, and another tenant's rows stay invisible.
 *
 * This is the part of the rehearsal that can run without a hosted project; the
 * hosted steps and the receipt to fill in live in docs/schema-operations.md.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { diffProjections, projectSchema } from "./schema-projection.mjs";

const ms = (start) => Math.round(performance.now() - start);

/**
 * @param {import("./scratch-pg.mjs").Scratch} scratch cluster holding the seeded `postgres` database
 * @param {{ identity: string; otherIdentity: string; workspaceTables: string[]; restoredDb?: string }} opts
 *   identity: disposable test user id whose workspace must load;
 *   otherIdentity: a second tenant whose rows must stay invisible to identity.
 */
export function rehearseRestore(scratch, opts) {
  const restoredDb = opts.restoredDb ?? "rq_restored";
  const dir = mkdtempSync(path.join(tmpdir(), "rq-restore-"));
  const archive = path.join(dir, "backup.dump");
  const conn = ["-h", scratch.socketDir, "-U", "postgres"];
  const timings = {};
  try {
    const sourceProjection = projectSchema(scratch);

    let t = performance.now();
    execFileSync(path.join(scratch.binDir, "pg_dump"), [...conn, "-Fc", "-f", archive, "postgres"], { stdio: "pipe" });
    timings.backupMs = ms(t);

    scratch.exec(`CREATE DATABASE ${restoredDb}`);
    t = performance.now();
    execFileSync(path.join(scratch.binDir, "pg_restore"), [...conn, "--no-owner", "-d", restoredDb, archive], { stdio: "pipe" });
    timings.restoreMs = ms(t);

    const restored = scratch.forDatabase(restoredDb);

    t = performance.now();
    const diff = diffProjections(sourceProjection, projectSchema(restored));
    timings.validateSchemaMs = ms(t);

    // "Sign in" locally = act as the disposable identity under RLS (the same
    // auth.uid() stub the scratch harness uses for every policy test).
    const asIdentity = (sql) =>
      restored.exec(
        `RESET ROLE; SELECT set_config('app.uid', '${opts.identity}', false); SET ROLE authenticated; ${sql}; RESET ROLE;`,
      );
    t = performance.now();
    const counts = {};
    for (const table of opts.workspaceTables) {
      const out = asIdentity(`SELECT count(*) FROM public.${table}`).trim().split("\n").at(-1);
      counts[table] = Number(out);
    }
    timings.loadWorkspaceMs = ms(t);

    const sourceCounts = {};
    for (const table of opts.workspaceTables) {
      sourceCounts[table] = Number(
        scratch.exec(`SELECT count(*) FROM public.${table} WHERE user_id = '${opts.identity}'`).trim(),
      );
    }
    const leaked = {};
    for (const table of opts.workspaceTables) {
      const out = asIdentity(
        `SELECT count(*) FROM public.${table} WHERE user_id = '${opts.otherIdentity}'`,
      ).trim().split("\n").at(-1);
      leaked[table] = Number(out);
    }
    const isolated = Object.values(leaked).every((n) => n === 0);
    const workspaceMatches = opts.workspaceTables.every((tbl) => counts[tbl] === sourceCounts[tbl]);
    const loaded = Object.values(counts).some((n) => n > 0);

    return {
      timings,
      schemaDiff: diff,
      counts,
      sourceCounts,
      leaked,
      ok: diff.onlyInA.length === 0 && diff.onlyInB.length === 0 && workspaceMatches && loaded && isolated,
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
