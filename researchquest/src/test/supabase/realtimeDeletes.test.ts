/**
 * What Supabase Realtime can see of a delete. It reads the replication stream, and
 * matches the app's `user_id=eq.<me>` filter against the old row found there. It does
 * so for every subscriber, whoever owns the row, so the old row must hold no text.
 */
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bootstrapScratch } from "../../../scripts/lib/new-environment.mjs";
import { MIGRATIONS_DIR, PG_AVAILABLE, repoMigrationFiles, startScratch } from "../../../scripts/lib/scratch-pg.mjs";

const OWNER = "11111111-1111-1111-1111-111111111111";

describe.skipIf(!PG_AVAILABLE)("deletes in the replication stream", () => {
  let scratch: ReturnType<typeof startScratch>;
  beforeAll(() => {
    scratch = startScratch({ bootstrap: "platform", settings: ["wal_level=logical"] });
    bootstrapScratch(scratch);
    scratch.exec(`INSERT INTO auth.users (id) VALUES ('${OWNER}')`);
    scratch.exec("SELECT pg_create_logical_replication_slot('realtime', 'test_decoding')");
  }, 60_000);
  afterAll(() => scratch?.stop());

  it.each([
    ["notes", "(user_id, markdown_body)", "'x'"],
    ["papers", "(user_id, title)", "'x'"],
    ["ideas", "(user_id, title, description)", "'x', 'x'"],
    ["tasks", "(user_id, title)", "'x'"],
    ["feed_items", "(user_id, type, title)", "'paper', 'x'"],
  ])("a deleted row in %s leaves its id and its owner, nothing else", (table, columns, values) => {
    const id = scratch.exec(`INSERT INTO public.${table} ${columns} VALUES ('${OWNER}', ${values}) RETURNING id`).trim();
    scratch.exec(`DELETE FROM public.${table}`);
    const stream = scratch.exec("SELECT data FROM pg_logical_slot_get_changes('realtime', NULL, NULL)");
    expect(stream.split("\n").filter((line) => line.includes(": DELETE:"))).toEqual([
      `table public.${table}: DELETE: id[uuid]:'${id}' user_id[uuid]:'${OWNER}'`,
    ]);
  });

  it.each(["notes", "papers", "tasks", "feed_items"])("an unfinished index on %s is refused, not switched to", (table) => {
    const file = repoMigrationFiles().find((name) => name.endsWith(`_realtime_delete_owner_${table}.sql`))!;
    scratch.exec(`ALTER TABLE public.${table} REPLICA IDENTITY DEFAULT`);
    scratch.exec(`UPDATE pg_index SET indisvalid = false WHERE indexrelid = 'public.${table}_id_user_id_key'::regclass`);
    expect(() => scratch.applyFile(path.join(MIGRATIONS_DIR, file))).toThrow(/was not built completely/);
    expect(scratch.exec(`SELECT relreplident FROM pg_class WHERE oid = 'public.${table}'::regclass`).trim()).toBe("d");
  });
});
