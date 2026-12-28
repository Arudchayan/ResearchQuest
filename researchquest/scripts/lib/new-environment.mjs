/** The comparison behind `check:new-environment`. */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { replayFullHistory } from "./full-history.mjs";
import { catalogFacts, countFacts, diffFacts } from "./schema-catalog.mjs";
import { startScratch } from "./scratch-pg.mjs";

const COMMAND = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "bootstrap-database.mjs");

/** Newer Supabase projects no longer grant new objects to the API roles. */
const WITHOUT_DEFAULT_GRANTS = ["TABLES", "FUNCTIONS", "SEQUENCES"]
  .map((kind) => `ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON ${kind} FROM anon, authenticated, service_role;`)
  .join("\n");

/** Run the documented command against a scratch cluster. */
export function bootstrapScratch(scratch) {
  const url = `postgresql://postgres@/postgres?host=${encodeURIComponent(scratch.socketDir)}`;
  execFileSync(process.execPath, [COMMAND, "--database-url", url], { stdio: "pipe" });
}

/**
 * PostgreSQL prints a CHECK differently once it has been read back from its own
 * output (casts move, nested ANDs flatten), as every dumped schema has been.
 * Read them all back once more so both sides are written the same way.
 */
const REWRITE_CHECKS = `
  DO $$
  DECLARE c record;
  BEGIN
    FOR c IN
      SELECT conrelid::regclass AS tbl, conname, pg_get_constraintdef(oid) AS def
      FROM pg_constraint WHERE connamespace = 'public'::regnamespace AND contype = 'c' AND conrelid <> 0
    LOOP
      EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I, ADD CONSTRAINT %I %s', c.tbl, c.conname, c.conname, c.def);
    END LOOP;
  END $$;`;

function schemaFacts(scratch) {
  scratch.execFile(REWRITE_CHECKS);
  return catalogFacts(scratch);
}

function withScratch(run) {
  const scratch = startScratch({ bootstrap: "platform" });
  try {
    return run(scratch);
  } finally {
    scratch.stop();
  }
}

export function compareNewEnvironment() {
  const { server, history } = withScratch((scratch) => {
    replayFullHistory(scratch);
    return { server: scratch.exec("SHOW server_version").trim(), history: schemaFacts(scratch) };
  });
  const builds = [
    { label: "API roles granted new objects by default", setup: "" },
    { label: "no default grants", setup: WITHOUT_DEFAULT_GRANTS },
  ].map(({ label, setup }) =>
    withScratch((scratch) => {
      if (setup) scratch.execFile(setup);
      bootstrapScratch(scratch);
      const { onlyInA, onlyInB } = diffFacts(history, schemaFacts(scratch));
      return { label, onlyInHistory: onlyInA, onlyInNew: onlyInB };
    }),
  );
  return { server, counts: countFacts(history), builds };
}
