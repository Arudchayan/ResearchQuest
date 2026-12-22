/**
 * Gateway side of Idempotency-Key. The database function is a stand-in here;
 * its real locking and rollback run against PostgreSQL in
 * researchquest/src/test/supabase/apiGatewayWrites.test.ts.
 */
import {
  deepStrictEqual as assertEquals,
  notEqual as assertNotEqual,
} from "node:assert/strict";
import { hashRequest } from "../_shared/idempotency.ts";
import { callGateway, json, MemoryDatabase, OWNER } from "./gateway_harness.ts";

const NOTE = "00000000-0000-4000-8000-000000000020";
const FOREIGN = "00000000-0000-4000-8000-000000000021";
const KEYED = { "Idempotency-Key": "retry-1" };
const SESSION = { Authorization: "Bearer session.jwt" };

type KeyRow = Record<string, unknown> & { request_hash: string };

function database() {
  const db = new MemoryDatabase();
  const keys: KeyRow[] = db.tables.api_idempotency_keys = [] as unknown as KeyRow[];
  db.rpc.api_create_idempotent = (args) => {
    const scope = {
      user_id: args.p_user_id,
      credential: args.p_credential,
      operation: args.p_operation,
      idempotency_key: args.p_idempotency_key,
    };
    const existing = keys.find((row) =>
      Object.entries(scope).every(([name, value]) => row[name] === value)
    );
    if (existing) {
      return json(
        existing.request_hash === args.p_request_hash
          ? { outcome: "replayed", result: existing.result }
          : { outcome: "mismatch" },
      );
    }
    const data = (args.p_rows as { row: Record<string, unknown> }[]).map(({ row }) => ({
      id: crypto.randomUUID(),
      created_at: "2026-01-01T00:00:00.000001+00:00",
      updated_at: "2026-01-01T00:00:00.000001+00:00",
      ...row,
    }));
    (db.tables[args.p_table as string] ??= []).push(...structuredClone(data));
    const result = { data, errors: args.p_errors };
    keys.push({
      ...scope,
      request_hash: args.p_request_hash as string,
      result,
      expires_at: "2999-01-01T00:00:00.000Z",
    });
    return json({ outcome: "created", result });
  };
  return db;
}

async function post(
  db: MemoryDatabase,
  path: string,
  body: unknown,
  headers: Record<string, string> = KEYED,
) {
  const response = await callGateway(path, {
    method: "POST",
    headers,
    body: typeof body === "string" ? body : JSON.stringify(body),
  }, db.answer);
  return {
    status: response.status,
    replayed: response.headers.get("Idempotency-Replayed"),
    etag: response.headers.get("ETag"),
    body: await response.json(),
  };
}

Deno.test("a retry after a lost response returns the original result and leaves one row", async () => {
  const db = database();
  const original = await post(db, "/notes", { title: "A", markdown_body: "Text" });
  assertEquals([original.status, original.replayed], [201, null]);
  // Edited before the retry arrives: the original result still comes back.
  db.tables.notes[0].title = "Edited in the app";

  const retry = await post(db, "/notes", '{ "markdown_body": "Text", "title": "A" }');
  assertEquals(retry, { ...original, replayed: "true" });
  assertEquals(db.tables.notes.length, 1);
  assertEquals(db.audits.map((row) => row.metadata), [{}, { idempotent_replay: true }]);
});

Deno.test("a batch retry returns the original rows and item errors", async () => {
  const db = database();
  const items = [{ title: "A" }, { title: "" }, { title: "B" }];
  const original = await post(db, "/tasks:batchCreate", { items });
  assertEquals(original.status, 207);
  assertEquals(original.body.errors, [{ index: 1, error: "title is required" }]);
  assertEquals(await post(db, "/tasks:batchCreate", { items }), { ...original, replayed: "true" });
  assertEquals(db.tables.tasks.length, 2);
});

Deno.test("a key reused for a different body is a conflict and creates nothing", async () => {
  const db = database();
  await post(db, "/notes", { markdown_body: "One" });
  const reused = await post(db, "/notes", { markdown_body: "Two" });
  assertEquals([reused.status, reused.body.error.code], [409, "CONFLICT"]);
  assertEquals(db.tables.notes.length, 1);
});

Deno.test("a key counts only for its own credential and operation", async () => {
  const db = database();
  const body = { title: "Same" };
  const first = await post(db, "/tasks", body);
  await post(db, "/goals", body);
  db.apiKeyId = "00000000-0000-4000-8000-0000000000ee";
  const otherKey = await post(db, "/tasks", body);
  const session = await post(db, "/tasks", body, { ...KEYED, ...SESSION });
  assertEquals([first, otherKey, session].map((result) => result.replayed), [null, null, null]);
  assertEquals(new Set([first, otherKey, session].map((result) => result.body.data.id)).size, 3);
  assertEquals(
    db.tables.api_idempotency_keys.map((row) => [row.user_id, row.credential, row.operation]),
    [
      [OWNER, "00000000-0000-4000-8000-0000000000ff", "tasks.create"],
      [OWNER, "00000000-0000-4000-8000-0000000000ff", "goals.create"],
      [OWNER, "00000000-0000-4000-8000-0000000000ee", "tasks.create"],
      [OWNER, "session", "tasks.create"],
    ],
  );
});

Deno.test("creates without the header never touch the key store", async () => {
  const db = database();
  db.rpc = {};
  for (let i = 0; i < 2; i += 1) {
    assertEquals((await post(db, "/notes", { markdown_body: "Text" }, {})).status, 201);
  }
  assertEquals([db.tables.notes.length, db.tables.api_idempotency_keys.length], [2, 0]);
});

Deno.test("a keyed create fails closed when the database cannot honour the key", async () => {
  const db = database();
  db.rpc.api_create_idempotent = () =>
    json({ code: "PGRST202", message: "Could not find the function public.api_create_idempotent" }, 404);
  const result = await post(db, "/notes", { markdown_body: "Text" });
  assertEquals([result.status, result.body.error.message], [500, "Failed to create notes"]);
  assertEquals("details" in result.body.error, false);
  assertEquals(db.tables.notes, undefined);
});

Deno.test("invalid keys and bodies are rejected without using the key", async () => {
  const db = database();
  for (const key of ["", "x".repeat(256), "caf\u00e9"]) {
    assertEquals((await post(db, "/notes", { markdown_body: "Text" }, { "Idempotency-Key": key })).status, 400);
  }
  assertEquals((await post(db, "/notes", {})).status, 400);
  assertEquals((await post(db, "/notes", { markdown_body: "Text" })).status, 201);
});

Deno.test("a paper retry does not add a second reading task", async () => {
  const db = database();
  await post(db, "/papers", { title: "Paper" });
  await post(db, "/papers", { title: "Paper" });
  assertEquals([db.tables.papers.length, db.tables.tasks.length], [1, 1]);
});

Deno.test("idea links are checked on the first request and replayed after a link is deleted", async () => {
  const db = database();
  db.tables.notes = [{ id: NOTE, user_id: OWNER }];
  const idea = { title: "Idea", linked_note_ids: [NOTE] };
  const original = await post(db, "/ideas", idea);
  assertEquals(original.status, 201);
  db.tables.notes = [];
  assertEquals(await post(db, "/ideas", idea), { ...original, replayed: "true" });

  const foreign = { title: "Idea", linked_note_ids: [FOREIGN] };
  const rejected = await post(db, "/ideas", foreign, { "Idempotency-Key": "other" });
  assertEquals(rejected.status, 500);
  // A session create drops links it cannot use, as save_idea_with_links does.
  const dropped = await post(db, "/ideas", foreign, { ...KEYED, ...SESSION });
  assertEquals([dropped.status, dropped.body.data.linked_note_ids], [201, []]);
});

Deno.test("the request fingerprint ignores key order but not content or shape", async () => {
  const hash = await hashRequest({ a: 1, b: [{ c: 2, d: 3 }] });
  assertEquals(await hashRequest({ b: [{ d: 3, c: 2 }], a: 1 }), hash);
  assertNotEqual(await hashRequest({ a: 1, b: [{ c: 2, d: 4 }] }), hash);
  assertNotEqual(await hashRequest({ a: 1 }), await hashRequest([["a", 1]]));
});
