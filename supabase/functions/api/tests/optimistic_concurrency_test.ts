import { deepStrictEqual as assertEquals } from "node:assert/strict";
import { callGateway, json, MemoryDatabase, OWNER } from "./gateway_harness.ts";

const ID = "00000000-0000-4000-8000-000000000010";
const REVISION = "2026-01-01T00:00:00.000001+00:00";
const RESOURCES = {
  notes: { table: "notes", field: "title" },
  papers: { table: "papers", field: "title" },
  ideas: { table: "ideas", field: "title" },
  tasks: { table: "tasks", field: "title" },
  topics: { table: "topics", field: "name" },
  goals: { table: "research_goals", field: "title" },
} as const;

function databaseWith(table: string, user_id = OWNER) {
  const db = new MemoryDatabase();
  let tick = 1;
  db.now = () => `2026-01-01T00:00:00.${String(++tick).padStart(6, "0")}+00:00`;
  db.tables[table] = [{
    id: ID,
    user_id,
    title: "Original",
    name: "Original",
    created_at: REVISION,
    updated_at: REVISION,
  }];
  return db;
}

async function send(
  db: MemoryDatabase,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  const response = await callGateway(path, {
    method,
    headers,
    ...(body ? { body: JSON.stringify(body) } : {}),
  }, db.answer);
  return { status: response.status, etag: response.headers.get("ETag"), body: await response.json() };
}

for (const [resource, { table, field }] of Object.entries(RESOURCES)) {
  Deno.test(`${resource}: from two reads of one revision the first edit wins and the stale one is rejected`, async () => {
    const db = databaseWith(table);
    const path = `/${resource}/${ID}`;
    const [one, two] = [await send(db, "GET", path), await send(db, "GET", path)];
    assertEquals(one.etag, `"${REVISION}"`);

    const first = await send(db, "PATCH", path, { [field]: "First" }, { "If-Match": one.etag! });
    assertEquals(first.status, 200);
    assertEquals(first.etag, `"${first.body.data.updated_at}"`);

    const stale = await send(db, "PATCH", path, { [field]: "Second" }, { "If-Match": two.etag! });
    assertEquals(stale.status, 412);
    assertEquals(stale.body.error.code, "PRECONDITION_FAILED");
    assertEquals(stale.body.error.details, { current_revision: first.body.data.updated_at });
    assertEquals(stale.etag, first.etag);
    assertEquals(db.tables[table][0][field], "First");
    assertEquals(db.audits.length, 1);

    // Recovery: reread, reapply, retry.
    const reread = await send(db, "GET", path);
    const retried = await send(db, "PATCH", path, { [field]: "Second" }, { "If-Match": reread.etag! });
    assertEquals([retried.status, db.tables[table][0][field]], [200, "Second"]);
  });

  Deno.test(`${resource}: updates without If-Match stay unconditional`, async () => {
    const db = databaseWith(table);
    for (const [value, headers] of [["A", {}], ["B", {}], ["C", { "If-Match": "*" }]] as const) {
      const result = await send(db, "PATCH", `/${resource}/${ID}`, { [field]: value }, headers);
      assertEquals([result.status, db.tables[table][0][field]], [200, value]);
    }
  });
}

Deno.test("a missing or foreign item is still 404 with If-Match", async () => {
  const db = databaseWith("notes", "00000000-0000-4000-8000-000000000999");
  const result = await send(db, "PATCH", `/notes/${ID}`, { title: "X" }, {
    "If-Match": `"${REVISION}"`,
  });
  assertEquals([result.status, result.body.error.code], [404, "NOT_FOUND"]);
  assertEquals(db.tables.notes[0].title, "Original");
});

Deno.test("If-Match accepts weak and bare revisions and rejects anything else", async () => {
  for (const header of [`W/"${REVISION}"`, REVISION]) {
    const db = databaseWith("notes");
    assertEquals(
      (await send(db, "PATCH", `/notes/${ID}`, { title: "X" }, { "If-Match": header })).status,
      200,
    );
  }
  for (const header of ["", '""', '"abc"', `"${REVISION}", "${REVISION}"`]) {
    const db = databaseWith("notes");
    const result = await send(db, "PATCH", `/notes/${ID}`, { title: "X" }, { "If-Match": header });
    assertEquals([header, result.status], [header, 400]);
    assertEquals(db.tables.notes[0].title, "Original");
  }
});

Deno.test("session edits to ideas pass the revision to the database and map its rejection to 412", async () => {
  const db = databaseWith("ideas");
  const calls: unknown[] = [];
  db.rpc.save_idea_with_links_if_current = (args) => {
    calls.push([args.p_expected_updated_at, args.p_idea_id, args.p_title]);
    return json({ code: "PT412", message: "idea is not at the expected revision" }, 412);
  };
  db.rpc.save_idea_with_links = (args) => {
    calls.push(["unconditional", args.p_idea_id, args.p_title]);
    return json({ ...db.tables.ideas[0], title: args.p_title });
  };
  const session = { Authorization: "Bearer session.jwt" };
  const older = "2025-12-31T00:00:00.000001+00:00";
  const stale = await send(db, "PATCH", `/ideas/${ID}`, { title: "X" }, {
    ...session,
    "If-Match": `"${older}"`,
  });
  assertEquals([stale.status, stale.body.error.details], [412, { current_revision: REVISION }]);
  assertEquals((await send(db, "PATCH", `/ideas/${ID}`, { title: "Y" }, session)).status, 200);
  assertEquals(calls, [[older, ID, "X"], ["unconditional", ID, "Y"]]);
});
