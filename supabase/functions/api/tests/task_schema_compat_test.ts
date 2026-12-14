import { deepStrictEqual as assertEquals } from "node:assert/strict";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { type AuthContext } from "../_shared/auth.ts";
import { handleEntityRoute } from "../routes/entities.ts";

const owner = "00000000-0000-4000-8000-000000000001";
const rowId = "00000000-0000-4000-8000-000000000002";
const ideaId = "00000000-0000-4000-8000-000000000003";
type Problem = { code: string; message: string };

function fixture(problem?: Problem, opts: { scopes?: string[]; rowMissing?: boolean } = {}) {
  const requests: { method: string; select: string | null; owner: string | null; id: string | null }[] = [];
  const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), {
    status, headers: { "content-type": "application/json" },
  });
  const client = createClient("https://fixture.example", "synthetic-key", { global: {
    fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/api_key_audit")) return json(null, 201);
      if (!url.pathname.endsWith("/tasks")) throw new Error("Unexpected table");
      const select = url.searchParams.get("select");
      requests.push({
        method: init?.method ?? "GET", select, owner: url.searchParams.get("user_id"),
        id: url.searchParams.get("id"),
      });
      if (select === "source_idea_id") {
        assertEquals(url.searchParams.get("limit"), "0");
        return problem ? json(problem, 400) : json([]);
      }
      if (opts.rowMissing) return json([]);
      const row = { id: rowId, user_id: owner, title: "Fixture",
        ...(select?.split(",").includes("source_idea_id") ? { source_idea_id: ideaId } : {}) };
      const accept = new Headers(init?.headers).get("accept");
      return accept === "application/vnd.pgrst.object+json" ? json(row) : json([row]);
    },
  } });
  const ctx: AuthContext = { userId: owner, apiKeyId: "key", authMode: "api_key",
    scopes: opts.scopes ?? ["tasks:read", "tasks:write"], supabaseAdmin: client, supabaseUser: client };
  return { requests, async run(method: string, path: string, body?: unknown) {
    const req = new Request(`https://gateway.example${path}`, {
      method, ...(body ? { body: JSON.stringify(body), headers: { "content-type": "application/json" } } : {}),
    });
    return (await handleEntityRoute(ctx, req, path.split("?")[0], {}))!;
  } };
}

const missingColumn = { code: "42703", message: "column tasks.source_idea_id does not exist" };
for (const problem of [undefined, missingColumn, { code: "PGRST204", message: "Could not find the 'source_idea_id' column of 'tasks' in the schema cache" }]) {
  Deno.test(`tasks projections preserve CRUD on ${problem?.code ?? "migrated schema"}`, async () => {
    const f = fixture(problem);
    const cases = [
      ["GET", "/tasks?limit=1", undefined, 200, ["GET"]],
      ["GET", "/tasks/" + rowId, undefined, 200, ["GET"]],
      ["POST", "/tasks", { title: "New task" }, 201, ["POST"]],
      ["PATCH", "/tasks/" + rowId, { title: "New title" }, 200, ["PATCH"]],
      ["POST", "/tasks:batchCreate", [{ title: "A" }, { title: "B" }], 201, ["POST", "POST"]],
    ] as const;
    for (const [method, path, body, status, statements] of cases) {
      f.requests.length = 0;
      const response = await f.run(method, path, body);
      assertEquals(response.status, status);
      const { data } = await response.json();
      for (const row of Array.isArray(data) ? data : [data]) {
        assertEquals(row.source_idea_id, problem ? undefined : ideaId);
      }
      const [probe, ...actions] = f.requests;
      assertEquals(probe.select, "source_idea_id");
      assertEquals(probe.owner, "eq." + owner);
      assertEquals(actions.map(row => row.method), [...statements]);
      for (const action of actions) {
        assertEquals(action.select?.split(",").includes("source_idea_id"), !problem);
        if (action.method !== "POST") assertEquals(action.owner, "eq." + owner);
        if (path.endsWith(rowId)) assertEquals(action.id, "eq." + rowId);
      }
    }
  });
}

Deno.test("scope rejection does not probe and permission or unrelated column errors never fall back", async () => {
  const denied = fixture(undefined, { scopes: ["notes:read"] });
  assertEquals((await denied.run("GET", "/tasks")).status, 403);
  assertEquals(denied.requests.length, 0);
  for (const problem of [
    { code: "42501", message: "permission denied for source_idea_id" },
    { code: "42703", message: "column tasks.subtasks does not exist" },
  ]) {
    const f = fixture(problem);
    assertEquals((await f.run("POST", "/tasks", { title: "No write" })).status, 500);
    assertEquals(f.requests.map(r => r.method), ["GET"]);
  }
});

Deno.test("a task not owned by the caller remains a 404 with the legacy projection", async () => {
  const f = fixture(missingColumn, { rowMissing: true });
  assertEquals((await f.run("GET", "/tasks/" + rowId)).status, 404);
  assertEquals(f.requests[1].owner, "eq." + owner);
});
