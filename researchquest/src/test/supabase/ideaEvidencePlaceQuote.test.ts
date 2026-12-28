/** The place and quotation of evidence in the migrated schema, on real PostgreSQL. */
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildOrders, readHistoryMap } from "../../../scripts/lib/migration-history.mjs";
import { DEFAULT_REPLAY_FROM, replayOrder } from "../../../scripts/lib/migration-replay.mjs";
import { MIGRATIONS_DIR, PG_AVAILABLE, REPO_ROOT, repoMigrationFiles, type Scratch } from "../../../scripts/lib/scratch-pg.mjs";

const OWNER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const PAPER = "33333333-3333-4333-8333-333333333333";
const NOTE = "44444444-4444-4444-8444-444444444444";
const migration = path.join(MIGRATIONS_DIR, "1796915200_idea_evidence_place_quote.sql");
const rollback = path.join(REPO_ROOT, "docs/sql/rollback-idea-evidence-place-quote.sql");

describe.skipIf(!PG_AVAILABLE)("the place and quotation of evidence in PostgreSQL", () => {
  let db: Scratch;
  beforeAll(() => {
    const { repo } = buildOrders(repoMigrationFiles(), readHistoryMap().rows, { from: DEFAULT_REPLAY_FROM });
    const replayed = replayOrder(repo, { keep: true });
    db = replayed.scratch!;
    const failed = replayed.steps.filter(({ status }) => status === "failed");
    if (failed.length > 0) throw new Error(`Migrations failed: ${JSON.stringify(failed)}`);
    db.exec(`
      -- Parts of the base schema that the scratch bootstrap leaves out.
      ALTER TABLE public.ideas
        ADD COLUMN IF NOT EXISTS stage varchar(50) DEFAULT 'Seed',
        ADD COLUMN IF NOT EXISTS linked_note_ids text[] DEFAULT '{}',
        ADD COLUMN IF NOT EXISTS linked_paper_ids text[] DEFAULT '{}';
      CREATE POLICY "own ideas" ON public.ideas TO authenticated
        USING ((select auth.uid()) = user_id) WITH CHECK ((select auth.uid()) = user_id);
      INSERT INTO auth.users (id) VALUES ('${OWNER}'), ('${OTHER}');
      INSERT INTO public.papers (id, user_id, title) VALUES ('${PAPER}', '${OWNER}', 'Paper');
      INSERT INTO public.notes (id, user_id, title) VALUES ('${NOTE}', '${OWNER}', 'Note');`);
  }, 120_000);
  afterAll(() => db?.stop());

  const json = (value: unknown) => `'${JSON.stringify(value).replace(/'/g, "''")}'::jsonb`;
  /** The last line a signed-in user's statement prints. */
  const as = (user: string, sql: string) =>
    db.exec(`SELECT set_config('app.uid', '${user}', false); SET ROLE authenticated; ${sql}`).trim().split("\n").at(-1) ?? "";
  type Saved = { id: string; title: string; updated_at: string; evidence_annotations: Record<string, object> };
  const save = (args: string, user = OWNER, name = "save_idea_with_links") =>
    JSON.parse(as(user, `SELECT to_jsonb(public.${name}(${args}));`)) as Saved;
  const create = (annotations: object) => save(`p_user_id => '${OWNER}', p_title => 'Idea',
    p_linked_note_ids => ARRAY['${NOTE}'], p_linked_paper_ids => ARRAY['${PAPER}'],
    p_details => ${json({ evidence_annotations: annotations })}`);
  const rename = (idea: string, user = OWNER) => save(`p_user_id => '${user}', p_idea_id => '${idea}', p_title => 'Renamed'`, user);
  const FULL = { stance: "supports", rationale: "Why", locator: "p. 4", quote: "We found\nfewer." };

  it("stores them, trimmed and within their limits, and drops an entry that says nothing", () => {
    expect(create({
      [PAPER]: { stance: "supports", locator: ` p. 4\n`, quote: `\n${"q".repeat(2100)}`, colour: "red" },
      [NOTE]: { stance: "maybe", locator: " ", quote: "\n" },
    }).evidence_annotations).toEqual({ [PAPER]: { stance: "supports", locator: "p. 4", quote: "q".repeat(2000) } });
    expect(create({ [NOTE]: { quote: "Only a quotation" }, [PAPER]: { locator: "x".repeat(101) } }).evidence_annotations)
      .toEqual({ [NOTE]: { quote: "Only a quotation" }, [PAPER]: { locator: "x".repeat(100) } });
  });

  it("keeps them when a client that does not know them saves the idea", () => {
    const { id } = create({ [PAPER]: FULL });
    const renamed = rename(id);
    expect(renamed).toMatchObject({ title: "Renamed", evidence_annotations: { [PAPER]: FULL } });
    // The API gateway's If-Match path.
    const checked = save(
      `'${renamed.updated_at}', '${OWNER}', '${id}', 'Again', NULL, 'Seed', NULL, NULL`, OWNER, "save_idea_with_links_if_current");
    expect(checked).toMatchObject({ title: "Again", evidence_annotations: { [PAPER]: FULL } });
    // Removing the link removes what was said about it.
    expect(save(`p_user_id => '${OWNER}', p_idea_id => '${id}', p_title => 'Bare', p_linked_paper_ids => '{}'`).evidence_annotations).toEqual({});
  });

  it("is still callable only by a signed-in user, for their own ideas", () => {
    const { id } = create({ [PAPER]: FULL });
    expect(() => rename(id, OTHER)).toThrow(/not found/);
    const fn = "public.save_idea_with_links(uuid, uuid, text, text, text, text[], text[], text, jsonb)";
    expect(db.exec(`SELECT p.prosecdef, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE'), has_function_privilege('authenticated', p.oid, 'EXECUTE')
      FROM pg_proc p WHERE p.oid = '${fn}'::regprocedure`).trim()).toBe(`f|{"search_path=\\"\\""}|f|t`);
  });

  it("carries them through a backup, and restores a backup made before they existed", () => {
    const { id } = create({ [PAPER]: FULL });
    const older = create({ [NOTE]: { stance: "challenges", rationale: "Old" } });
    const snapshot = JSON.parse(as(OWNER, "SELECT public.read_backup_snapshot();")) as { ideas: Saved[] };
    const backedUp = snapshot.ideas.filter((idea) => idea.id === id || idea.id === older.id);
    db.exec(`DELETE FROM public.ideas WHERE id IN ('${id}', '${older.id}')`);
    as(OWNER, `SELECT public.restore_workspace_backup(${json({ ideas: backedUp })});`);
    const stored = (idea: string) => JSON.parse(db.exec(`SELECT evidence_annotations FROM public.ideas WHERE id = '${idea}'`)) as object;
    expect(stored(id)).toEqual({ [PAPER]: FULL });
    expect(stored(older.id)).toEqual({ [NOTE]: { stance: "challenges", rationale: "Old" } });
  });

  // Last: it changes the function the tests above use.
  it("can be rolled back without touching stored evidence, and applied again", () => {
    const { id } = create({ [PAPER]: FULL });
    const stored = () => JSON.parse(db.exec(`SELECT evidence_annotations FROM public.ideas WHERE id = '${id}'`)) as object;
    db.applyFile(rollback);
    expect(stored()).toEqual({ [PAPER]: FULL });
    expect(create({ [PAPER]: FULL }).evidence_annotations).toEqual({ [PAPER]: { stance: "supports", rationale: "Why" } });
    db.applyFile(migration);
    db.applyFile(migration);
    expect(rename(id).evidence_annotations).toEqual({ [PAPER]: FULL });
  });
});
