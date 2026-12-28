import {
  deepStrictEqual as assertEquals,
  match as assertMatch,
  notEqual as assertNotEqual,
} from "node:assert/strict";
import { causeCode, routeTemplate } from "../_shared/requestReference.ts";
import {
  apiKeyRow,
  type Backend,
  callGateway,
  captureLogs,
  json,
  OWNER,
} from "./gateway_harness.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const NOTE = "00000000-0000-4000-8000-00000000000a";
const SECRET = "unpublished finding about compound X";

/** Database that fails with a message quoting the caller's own content. */
const failing: Backend = (_request, url) => {
  if (url.pathname.endsWith("/api_keys")) return json(apiKeyRow(["*"]));
  if (url.pathname.endsWith("/api_key_audit")) return json(null, 201);
  return json({
    code: "23514",
    message: "new row violates check constraint",
    details: `Failing row contains (${SECRET}, ${OWNER}).`,
  }, 400);
};

Deno.test("a staged failure maps from the displayed reference to one sanitized log event", async () => {
  const { result, logs } = await captureLogs(async () => {
    const response = await callGateway(`/notes/${NOTE}?q=${encodeURIComponent(SECRET)}`, {
      headers: { "X-Request-Id": "chosen-by-caller" },
    }, failing);
    return { response, body: await response.json() };
  });

  assertEquals(result.response.status, 500);
  const reference = result.body.error.request_id;
  assertMatch(reference, UUID);
  assertEquals(result.response.headers.get("X-Request-Id"), reference);
  assertEquals(result.body.error.message, "Failed to get notes");

  const matching = logs.filter((line) => line.includes(reference));
  assertEquals(matching.length, 1);
  assertEquals(JSON.parse(matching[0]), {
    event: "api_error",
    request_id: reference,
    method: "GET",
    route: "/notes/:param",
    status: 500,
    code: "INTERNAL_ERROR",
    stage: "get notes",
    cause_code: "23514",
  });

  const everything = logs.join("\n");
  for (const private_ of [SECRET, NOTE, OWNER, "rq_synthetic", "chosen-by-caller", "check constraint"]) {
    assertEquals(everything.includes(private_), false, `logged ${private_}`);
  }
});

Deno.test("each failed request gets its own reference, including 4xx and unknown routes", async () => {
  const { result, logs } = await captureLogs(async () => {
    const bodies = [];
    for (const [path, authorization] of [["/notes", "nope"], [`/${SECRET}`, "Bearer rq_synthetic"]]) {
      const response = await callGateway(path, { headers: { Authorization: authorization } }, failing);
      bodies.push({ status: response.status, body: await response.json() });
    }
    return bodies;
  });
  assertEquals(result.map((entry) => entry.status), [401, 404]);
  assertNotEqual(result[0].body.error.request_id, result[1].body.error.request_id);
  const events = logs.filter((line) => line.startsWith("{")).map((line) => JSON.parse(line))
    .filter((event) => event.event === "api_error");
  assertEquals(
    events.map((event) => [event.request_id, event.route, event.status]),
    [
      [result[0].body.error.request_id, "/notes", 401],
      [result[1].body.error.request_id, "/:param", 404],
    ],
  );
});

Deno.test("an unexpected exception is traceable without its message", async () => {
  const { result, logs } = await captureLogs(async () => {
    const response = await callGateway("/notes", {}, (request, url) => {
      if (url.pathname.endsWith("/api_keys")) {
        return json({ ...apiKeyRow([]), scopes: { includes: SECRET } });
      }
      return failing(request, url);
    });
    return await response.json();
  });
  assertEquals(result.error.message, "Unexpected server error");
  const event = JSON.parse(logs.find((line) => line.includes(result.error.request_id))!);
  assertEquals([event.stage, event.cause_code], ["unhandled", "TypeError"]);
  assertEquals(logs.join("\n").includes(SECRET), false);
});

Deno.test("successful responses are unchanged", async () => {
  const response = await callGateway("/health", {}, failing);
  assertEquals(response.status, 200);
  assertEquals(response.headers.has("X-Request-Id"), false);
});

Deno.test("cause codes and route templates drop anything unrecognized", () => {
  assertEquals(causeCode({ code: "PGRST204", message: SECRET }), "PGRST204");
  assertEquals(causeCode({ code: SECRET }), "unknown");
  assertEquals(causeCode(null), "unknown");
  assertEquals(routeTemplate("/notes:batchCreate"), "/notes:batchCreate");
  assertEquals(routeTemplate(`/topics/${NOTE}/attach`), "/topics/:param/attach");
});
