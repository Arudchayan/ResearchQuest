import { deepStrictEqual as assertEquals } from "node:assert/strict";
import appContract from "../../../app-contract.json" with { type: "json" };
import { getOpenApiDocument } from "../_shared/openapi.ts";
import { callGateway, json, MemoryDatabase, OWNER } from "./gateway_harness.ts";

const rowId = "00000000-0000-4000-8000-000000000002";
const at = "2026-01-01T00:00:00.000Z";

/** Every column the API publishes, as declared by the app's own schema contract. */
const contract: Record<string, { columns: Record<string, unknown> }> = appContract.tables;

const { components } = getOpenApiDocument("https://gateway.example") as {
  components: { schemas: Record<string, { properties: Record<string, unknown> }> };
};

const COLLECTIONS = [
  ["notes", "notes", "Note", { markdown_body: "Body" }],
  ["papers", "papers", "Paper", { title: "New" }],
  ["ideas", "ideas", "Idea", { title: "New" }],
  ["topics", "topics", "Topic", { name: "New" }],
  ["tasks", "tasks", "Task", { title: "New" }],
  ["goals", "research_goals", "ResearchGoal", { title: "New" }],
] as const;

function database(table: string, columns: string[]) {
  const database = new MemoryDatabase();
  database.now = () => at;
  const stored = Object.fromEntries(columns.map((column) => [column, `stored ${column}`]));
  database.tables[table] = [{ ...stored, id: rowId, user_id: OWNER, created_at: at, updated_at: at }];
  // API-key callers cannot use the session-bound function.
  database.rpc.save_idea_with_links = () => json({ code: "42501", message: "No session" }, 403);
  return database;
}

const call = async (database: MemoryDatabase, method: string, path: string, body?: unknown) => {
  const response = await callGateway(path, {
    method,
    ...(body ? { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } } : {}),
  }, database.answer);
  return { status: response.status, data: (await response.json()).data };
};

for (const [collection, table, schema, input] of COLLECTIONS) {
  const columns = Object.keys(contract[table].columns).sort();

  Deno.test(`${collection} return every column the app uses and nothing internal`, async () => {
    const db = database(table, [...columns, "internal_column"]);
    for (const path of [`/${collection}`, `/${collection}?cursor=start`]) {
      const { status, data } = await call(db, "GET", path);
      assertEquals(status, 200);
      assertEquals(Object.keys(data[0]).sort(), columns);
    }
    for (const [method, body] of [["GET", undefined], ["PATCH", input]] as const) {
      const { status, data } = await call(db, method, `/${collection}/${rowId}`, body);
      assertEquals(status, 200);
      assertEquals(Object.keys(data).sort(), columns);
    }
    assertEquals(Object.keys(components.schemas[schema].properties).sort(), columns);
  });

  Deno.test(`${collection} keep working on a database without the newest columns`, async () => {
    const original = ["id", "user_id", "created_at", "updated_at", ...Object.keys(input)].sort();
    const db = database(table, original);
    const list = await call(db, "GET", `/${collection}`);
    assertEquals(list.status, 200);
    assertEquals(Object.keys(list.data[0]).sort(), original);
    assertEquals((await call(db, "GET", `/${collection}/${rowId}`)).status, 200);
    assertEquals((await call(db, "PATCH", `/${collection}/${rowId}`, input)).status, 200);
    assertEquals((await call(db, "POST", `/${collection}`, input)).status, 201);
    assertEquals((await call(db, "POST", `/${collection}:batchCreate`, [input, input])).status, 201);
  });
}

Deno.test("tasks due on the same day page without repeats or gaps", async () => {
  const db = new MemoryDatabase();
  const ids = Array.from({ length: 5 }, (_, i) => `00000000-0000-4000-8000-00000000010${i}`);
  db.tables.tasks = [...ids].reverse().map((id) => ({ id, user_id: OWNER, title: id, due_date: at }));
  const seen: string[] = [];
  for (const offset of [0, 2, 4]) {
    const { data } = await call(db, "GET", `/tasks?limit=2&offset=${offset}`);
    seen.push(...data.map((row: { id: string }) => row.id));
  }
  assertEquals(seen, ids);
});
