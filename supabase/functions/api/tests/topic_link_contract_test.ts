import { deepStrictEqual as assertEquals } from "node:assert/strict";
import type { AuthContext } from "../_shared/auth.ts";
import { handleEntityRoute } from "../routes/entities.ts";

const owner = "00000000-0000-4000-8000-000000000001";
const topicId = "00000000-0000-4000-8000-000000000002";
const noteId = "00000000-0000-4000-8000-000000000003";
const path = (action: string) => `/topics/${topicId}/${action}`;
const cors = { "Access-Control-Allow-Origin": "https://example.test" };
const body = { entity_type: "note", entity_id: noteId };
const topic = { id: topicId };
const note = { id: noteId };
const link = { id: "link", user_id: owner, topic_id: topicId, note_id: noteId };
const failure = { message: "fixture query failed" };

type FixtureRow = { data?: unknown; error?: unknown };
function fixture(
  results: Partial<Record<string, FixtureRow>>,
  scopes = ["topics:write"],
) {
  const calls: unknown[][] = [];
  const client = {
    from(table: string) {
      calls.push(["from", table]);
      const query = {
        select(fields: string) {
          calls.push(["select", fields]);
          return query;
        },
        eq(column: string, value: string) {
          calls.push(["eq", column, value]);
          return query;
        },
        upsert(row: unknown, opts: unknown) {
          calls.push(["upsert", row, opts]);
          return query;
        },
        delete() {
          calls.push(["delete"]);
          return query;
        },
        insert(row: unknown) {
          calls.push(["audit", row]);
          return Promise.resolve({});
        },
        single() {
          return Promise.resolve(results[table] ?? {});
        },
        maybeSingle() {
          return Promise.resolve(results[table] ?? {});
        },
      };
      return query;
    },
  };
  const ctx = {
    userId: owner,
    apiKeyId: null,
    scopes,
    authMode: "jwt",
    supabaseAdmin: client,
    supabaseUser: client,
  } as unknown as AuthContext;

  async function send(
    action: string,
    payload = JSON.stringify(body),
    route = path(action),
  ) {
    const req = new Request("https://example.test" + route, {
      method: "POST",
      body: payload,
    });
    const response = (await handleEntityRoute(ctx, req, route, cors))!;
    assertEquals(
      response.headers.get("Access-Control-Allow-Origin"),
      cors["Access-Control-Allow-Origin"],
    );
    return { status: response.status, body: await response.json() };
  }

  return { calls, send };
}

const error = (status: number, code: string, message: string) => ({
  status,
  body: { error: { code, message } },
});
const ownedLookup = (table: string, id: string) => [
  ["from", table],
  ["select", "id"],
  ["eq", "id", id],
  ["eq", "user_id", owner],
];

Deno.test("topic link routes preserve scope and validation order before querying", async () => {
  const denied = fixture({}, ["topics:read"]);
  assertEquals(
    await denied.send("attach"),
    error(403, "FORBIDDEN", "Missing required scope: topics:write"),
  );
  assertEquals(denied.calls, []);
  const bad = fixture({});
  assertEquals(
    await bad.send("detach", "{", "/topics/invalid/detach"),
    error(400, "VALIDATION_ERROR", "Invalid id"),
  );
  assertEquals(
    await bad.send("detach", "{"),
    error(400, "VALIDATION_ERROR", "Invalid JSON body"),
  );
  assertEquals(bad.calls, []);
});

for (const action of ["attach", "detach"]) {
  Deno.test(`topic ${action} distinguishes failed owner reads from missing rows`, async () => {
    for (
      const spec of [
        {
          rows: { topics: { error: failure } },
          expected: error(500, "INTERNAL_ERROR", "Failed to lookup topic"),
          queried: ownedLookup("topics", topicId),
        },
        {
          rows: { topics: { data: null } },
          expected: error(404, "NOT_FOUND", "Topic not found"),
          queried: ownedLookup("topics", topicId),
        },
        {
          rows: { topics: { data: topic }, notes: { error: failure } },
          expected: error(500, "INTERNAL_ERROR", "Failed to lookup entity"),
          queried: [
            ...ownedLookup("topics", topicId),
            ...ownedLookup("notes", noteId),
          ],
        },
        {
          rows: { topics: { data: topic }, notes: { data: null } },
          expected: error(404, "NOT_FOUND", "Entity not found"),
          queried: [
            ...ownedLookup("topics", topicId),
            ...ownedLookup("notes", noteId),
          ],
        },
      ]
    ) {
      const check = fixture(spec.rows);
      assertEquals(await check.send(action), spec.expected);
      assertEquals(check.calls, spec.queried);
    }
  });
}

Deno.test("attach and detach retain mutation filters, response shapes, and audit fields", async () => {
  const rows = {
    topics: { data: topic },
    notes: { data: note },
    topic_notes: { data: link },
  };
  const attached = fixture(rows);
  assertEquals(await attached.send("attach"), {
    status: 200,
    body: { data: link },
  });
  assertEquals(attached.calls.slice(8, -2), [
    ["from", "topic_notes"],
    ["upsert", { user_id: owner, topic_id: topicId, note_id: noteId }, {
      onConflict: "topic_id,note_id",
    }],
    ["select", "*"],
  ]);

  const detached = fixture(rows);
  assertEquals(await detached.send("detach"), {
    status: 200,
    body: { data: { detached: true } },
  });
  assertEquals(detached.calls.slice(8, -2), [
    ["from", "topic_notes"],
    ["delete"],
    ["eq", "topic_id", topicId],
    ["eq", "note_id", noteId],
    ["eq", "user_id", owner],
    ["select", "id"],
  ]);
  for (
    const [action, check] of [["attach", attached], [
      "detach",
      detached,
    ]] as const
  ) {
    assertEquals(check.calls.slice(-2), [
      ["from", "api_key_audit"],
      ["audit", {
        api_key_id: null,
        user_id: owner,
        action: `topics.${action}`,
        resource: `topic_notes/${topicId}/${noteId}`,
        status_code: 200,
        ip: null,
        user_agent: null,
        metadata: body,
      }],
    ]);
  }
});

Deno.test("detaching twice reports the final detached state both times", async () => {
  const lookup = { topics: { data: topic }, notes: { data: note } };
  const detached = { status: 200, body: { data: { detached: true } } };
  const audits: unknown[] = [];
  for (const row of [link, null]) {
    const check = fixture({ ...lookup, topic_notes: { data: row } });
    assertEquals(await check.send("detach"), detached);
    audits.push(
      ...check.calls.filter((entry) => entry[0] === "audit")
        .map((entry) => (entry[1] as { metadata: unknown }).metadata),
    );
  }
  assertEquals(audits, [body, { ...body, already_detached: true }]);

  // A bad reference stays distinguishable from an absent link.
  const missing = fixture({ topics: { data: topic }, notes: { data: null } });
  assertEquals(
    await missing.send("detach"),
    error(404, "NOT_FOUND", "Entity not found"),
  );
});

Deno.test("topic link mutations never write a successful audit on failure", async () => {
  const lookup = { topics: { data: topic }, notes: { data: note } };
  for (
    const [action, row, expected] of [
      [
        "attach",
        { data: null },
        error(500, "INTERNAL_ERROR", "Failed to attach topic"),
      ],
      [
        "detach",
        { error: failure },
        error(500, "INTERNAL_ERROR", "Failed to detach topic"),
      ],
    ] as const
  ) {
    const check = fixture({ ...lookup, topic_notes: row });
    assertEquals(await check.send(action), expected);
    assertEquals(check.calls.filter((entry) => entry[0] === "audit"), []);
  }
});
