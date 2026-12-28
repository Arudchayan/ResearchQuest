/**
 * `db:bootstrap` on scratch databases. `check:new-environment` (a CI step) proves
 * the result matches production's recorded history; this covers the command's
 * safety and shows that the comparison notices a difference.
 */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BASELINE_FILE } from "../../../scripts/lib/baseline.mjs";
import { bootstrapScratch } from "../../../scripts/lib/new-environment.mjs";
import { catalogFacts, diffFacts } from "../../../scripts/lib/schema-catalog.mjs";
import { PG_AVAILABLE, repoMigrationFiles, startScratch } from "../../../scripts/lib/scratch-pg.mjs";

const LEDGER = "SELECT version FROM supabase_migrations.schema_migrations ORDER BY version";

describe.skipIf(!PG_AVAILABLE)("setting up a new environment", () => {
  let scratch: ReturnType<typeof startScratch>;
  beforeAll(() => {
    scratch = startScratch({ bootstrap: "platform" });
    bootstrapScratch(scratch);
  }, 60_000);
  afterAll(() => scratch?.stop());

  it("records every migration, so a later push sends only what is new", () => {
    const recorded = scratch.exec(LEDGER).trim().split("\n");
    expect(recorded).toEqual(repoMigrationFiles().map((file) => file.split("_")[0]).sort());
  });

  it("pins search_path on every function that runs with its owner's rights", () => {
    const unpinned = scratch.exec(`
      SELECT p.proname FROM pg_proc p
      WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef
        AND NOT EXISTS (SELECT 1 FROM unnest(p.proconfig) c WHERE c LIKE 'search_path=%')`);
    expect(unpinned.trim()).toBe("");
  });

  it("creates a profile when an account is created", () => {
    const id = "11111111-1111-1111-1111-111111111111";
    scratch.exec(`INSERT INTO auth.users (id, email) VALUES ('${id}', 'new@example.com')`);
    expect(scratch.exec(`SELECT count(*) FROM public.user_profiles WHERE id = '${id}'`).trim()).toBe("1");
  });

  it("refuses a database that already has tables, and changes nothing", () => {
    const before = catalogFacts(scratch);
    expect(() => bootstrapScratch(scratch)).toThrow(/public schema already has tables/);
    expect(catalogFacts(scratch)).toEqual(before);
  });

  it("refuses the baseline on its own too, and leaves its grants out", () => {
    scratch.exec("REVOKE SELECT ON public.notes FROM authenticated");
    const before = catalogFacts(scratch);
    expect(() => execFileSync(path.join(scratch.binDir, "psql"), [
      "-h", scratch.socketDir, "-U", "postgres", "-d", "postgres", "--no-psqlrc", "-f", BASELINE_FILE,
    ], { stdio: "pipe" })).toThrow(/public schema already has tables/);
    expect(catalogFacts(scratch)).toEqual(before);
    scratch.exec("GRANT SELECT ON public.notes TO authenticated");
  });

  it.each([
    ["a policy", 'DROP POLICY "Users can view own notes" ON public.notes', /^policy: notes\.Users can view own notes/],
    ["a grant", "REVOKE EXECUTE ON FUNCTION public.global_search FROM authenticated", /^function grant: global_search.* authenticated$/],
    ["an index", "DROP INDEX public.idx_papers_publication_date", /^index: .*idx_papers_publication_date/],
    ["the unlogged mark of a table", "ALTER TABLE public.request_limits SET LOGGED", /^table: request_limits persistence=u /],
    ["a replica identity", "ALTER TABLE public.notes REPLICA IDENTITY DEFAULT", /^table: notes .* replica_identity=i notes_id_user_id_key$/],
  ])("the comparison notices %s that is missing", (_what, change, fact) => {
    const before = catalogFacts(scratch);
    scratch.exec(change);
    const { onlyInA } = diffFacts(before, catalogFacts(scratch));
    expect(onlyInA).toHaveLength(1);
    expect(onlyInA[0]).toMatch(fact);
  });
});
