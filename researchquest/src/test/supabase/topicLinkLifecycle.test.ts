/**
 * One topic unlink/delete scenario run against the demo adapter and the real
 * junction definitions, so the two cannot drift apart: links go, records stay.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { demoSupabase, resetDemoTablesToSeed } from "../../lib/demoSupabase";
import { DEMO_USER_ID } from "../../lib/demoData";
import { PG17_AVAILABLE, USER_A, startReplica, type Replica } from "./pg17ReplicaHarness";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");

const KINDS = [
  { table: "notes", links: "topic_notes", column: "note_id", id: "aaaaaaaa-1323-4aaa-8aaa-000000000001" },
  { table: "papers", links: "topic_papers", column: "paper_id", id: "aaaaaaaa-1323-4aaa-8aaa-000000000002" },
  { table: "ideas", links: "topic_ideas", column: "idea_id", id: "aaaaaaaa-1323-4aaa-8aaa-000000000003" },
] as const;
const REMOVED = "bbbbbbbb-1323-4bbb-8bbb-000000000001";
const KEPT = "bbbbbbbb-1323-4bbb-8bbb-000000000002";

type Row = Record<string, string>;
interface Store {
  insert: (table: string, row: Row) => Promise<void>;
  remove: (table: string, match: Row) => Promise<void>;
  /** The `column` values of rows matching `match`, sorted. */
  read: (table: string, column: string, match: Row) => Promise<string[]>;
}

async function scenario(store: Store, userId: string) {
  for (const [topic, name] of [[REMOVED, "Removed"], [KEPT, "Kept"]] as const) {
    await store.insert("topics", { id: topic, user_id: userId, name });
  }
  for (const { table, links, column, id } of KINDS) {
    await store.insert(table, { id, user_id: userId, title: `Linked ${table}` });
    for (const topic of [REMOVED, KEPT]) {
      await store.insert(links, { user_id: userId, topic_id: topic, [column]: id });
    }
  }

  // Unlinking one record leaves it, and its other memberships, in place.
  await store.remove("topic_notes", { topic_id: KEPT, note_id: KINDS[0].id });
  expect(await store.read("notes", "id", { id: KINDS[0].id })).toEqual([KINDS[0].id]);
  expect(await store.read("topic_notes", "topic_id", { note_id: KINDS[0].id })).toEqual([REMOVED]);
  await store.insert("topic_notes", { user_id: userId, topic_id: KEPT, note_id: KINDS[0].id });

  await store.remove("topics", { id: REMOVED });
  for (const { table, links, column, id } of KINDS) {
    expect(await store.read(table, "id", { id })).toEqual([id]);
    expect(await store.read(links, "topic_id", { [column]: id })).toEqual([KEPT]);
    expect(await store.read(links, column, { topic_id: REMOVED })).toEqual([]);
  }

  // Deleting a record takes its remaining links with it, never the topic.
  await store.remove("papers", { id: KINDS[1].id });
  expect(await store.read("topic_papers", "topic_id", { paper_id: KINDS[1].id })).toEqual([]);
  return store.read("topics", "id", { user_id: userId, name: "Kept" });
}

describe("topic link lifecycle (demo adapter)", () => {
  afterAll(() => resetDemoTablesToSeed());

  it("unlinks and deletes without removing the linked records", async () => {
    resetDemoTablesToSeed();
    const topics = await scenario(
      {
        insert: async (table, row) => {
          const { error } = await demoSupabase.from(table).insert(row);
          expect(error).toBeNull();
        },
        remove: async (table, match) => {
          let query = demoSupabase.from(table).delete();
          for (const [key, value] of Object.entries(match)) query = query.eq(key, value);
          expect((await query).error).toBeNull();
        },
        read: async (table, column, match) => {
          let query = demoSupabase.from(table).select(column);
          for (const [key, value] of Object.entries(match)) query = query.eq(key, value);
          const { data } = await query;
          return ((data ?? []) as unknown as Row[]).map((row) => row[column]!).sort();
        },
      },
      DEMO_USER_ID,
    );
    expect(topics).toEqual([KEPT]);
  });
});

describe.skipIf(!PG17_AVAILABLE)("topic link lifecycle (disposable PostgreSQL 17)", () => {
  let db: Replica;
  const where = (match: Row) =>
    Object.entries(match).map(([key, value]) => `${key} = '${value}'`).join(" AND ");

  beforeAll(async () => {
    db = startReplica({ through: "1765700000" });
    for (const { links } of KINDS) {
      db.exec(await readFile(path.join(repoRoot, `supabase/tables/${links}.sql`), "utf8"));
    }
  }, 30_000);
  afterAll(() => db?.stop());

  it("unlinks and deletes without removing the linked records", async () => {
    const topics = await scenario(
      {
        insert: async (table, row) => {
          db.exec(`INSERT INTO public.${table} (${Object.keys(row).join(", ")})
            VALUES (${Object.values(row).map((value) => `'${value}'`).join(", ")})`);
        },
        remove: async (table, match) => {
          db.exec(`DELETE FROM public.${table} WHERE ${where(match)}`);
        },
        read: async (table, column, match) =>
          db.exec(`SELECT ${column} FROM public.${table} WHERE ${where(match)} ORDER BY 1`)
            .split("\n")
            .filter(Boolean),
      },
      USER_A,
    );
    expect(topics).toEqual([KEPT]);
  });
});
