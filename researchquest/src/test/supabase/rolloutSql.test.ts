/** The SQL in docs/sql that the deploy runbook tells the owner to run. */
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { replayFullHistory } from "../../../scripts/lib/full-history.mjs";
import { applyMigration } from "../../../scripts/lib/migration-replay.mjs";
import { catalogFacts } from "../../../scripts/lib/schema-catalog.mjs";
import {
  MIGRATIONS_DIR, PG_AVAILABLE, REPO_ROOT, readText, repoMigrationFiles, startScratch,
} from "../../../scripts/lib/scratch-pg.mjs";

const NEWEST_IN_HISTORY_MAP = 1765700000;
const ROLLOUT = { first: 1796915300, last: 1796915700 };
const version = (file: string) => Number(file.split("_")[0]);
const check = readText(path.join(REPO_ROOT, "docs/sql/check-applied-migrations.sql"));
const recovery = JSON.parse(readText(path.join(REPO_ROOT, "supabase/MIGRATION_RECOVERY.json"))).migrations;

describe.skipIf(!PG_AVAILABLE)("the SQL for rolling out migrations", () => {
  const files = repoMigrationFiles().filter(
    (file) => version(file) > NEWEST_IN_HISTORY_MAP && version(file) <= ROLLOUT.last,
  );
  const rollout = files.filter((file) => version(file) >= ROLLOUT.first);
  let scratch: ReturnType<typeof startScratch>;
  let beforeRollout: string[];
  const applied = () =>
    scratch.exec(check).trim().split("\n").filter((row) => row.endsWith("|t")).map((row) => row.split("|")[0]);

  beforeAll(() => {
    scratch = startScratch({ bootstrap: "platform" });
    replayFullHistory(scratch, { through: NEWEST_IN_HISTORY_MAP });
  }, 60_000);
  afterAll(() => scratch?.stop());

  it("the check recognises each migration once it is applied, and not before", () => {
    expect(applied()).toEqual([]);
    files.forEach((file, index) => {
      if (file === rollout[0]) beforeRollout = catalogFacts(scratch);
      expect(applyMigration(scratch, MIGRATIONS_DIR, file).status).not.toBe("failed");
      expect(applied()).toEqual(files.slice(0, index + 1));
    });
  }, 60_000);

  it("each rollback, newest first, leads back to the schema before the rollout", () => {
    const rollbacks = new Set<string>(rollout.toReversed().map((file) => recovery[file].rollback));
    for (const file of rollbacks) scratch.applyFile(path.join(REPO_ROOT, file));
    expect(catalogFacts(scratch)).toEqual(beforeRollout);
    expect(applied()).toEqual(files.filter((file) => !rollout.includes(file)));
  }, 60_000);
});
