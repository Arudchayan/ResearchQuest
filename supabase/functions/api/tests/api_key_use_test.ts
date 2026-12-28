import { deepStrictEqual as assertEquals } from "node:assert/strict";
import { apiKeyRow, type Backend, callGateway, captureLogs, json } from "./gateway_harness.ts";

const KEY_ID = "00000000-0000-4000-8000-0000000000aa";

/** A key last used at `lastUsedAt`, on an account without notes. */
function backend(lastUsedAt: string | null, onUpdate: () => Response = () => json(null)) {
  const updates: Array<{ id: string | null; lastUsedAt: string }> = [];
  const answer: Backend = async (request, url) => {
    if (url.pathname.endsWith("/api_keys")) {
      if (request.method === "GET") {
        return json({ ...apiKeyRow(["notes:read"], KEY_ID), last_used_at: lastUsedAt });
      }
      updates.push({
        id: url.searchParams.get("id"),
        lastUsedAt: (await request.json()).last_used_at,
      });
      return onUpdate();
    }
    return url.pathname.endsWith("/api_key_audit") ? json(null, 201) : json([]);
  };
  return { answer, updates };
}

const secondsAgo = (seconds: number) => new Date(Date.now() - seconds * 1000).toISOString();

Deno.test("using a key records when it was used", async () => {
  for (const before of [null, secondsAgo(61)]) {
    const started = Date.now();
    const { answer, updates } = backend(before);
    const response = await callGateway("/notes", {}, answer);
    assertEquals(response.status, 200);
    await response.body?.cancel();
    assertEquals(updates.map((update) => update.id), [`eq.${KEY_ID}`]);
    const recorded = Date.parse(updates[0].lastUsedAt);
    assertEquals(recorded >= started && recorded <= Date.now(), true);
  }
});

Deno.test("a busy key is recorded once a minute, not on every request", async () => {
  const { answer, updates } = backend(secondsAgo(30));
  await (await callGateway("/notes", {}, answer)).body?.cancel();
  assertEquals(updates, []);
});

Deno.test("the request succeeds, and the log says so, when the use cannot be recorded", async () => {
  const { answer } = backend(null, () => json({ message: "permission denied" }, 403));
  const { result, logs } = await captureLogs(() => callGateway("/notes", {}, answer));
  assertEquals(result.status, 200);
  await result.body?.cancel();
  assertEquals(logs.some((line) => line.includes("record key use")), true);
});

Deno.test("the response does not wait where the runtime can finish the work later", async () => {
  const runtime = globalThis as { EdgeRuntime?: unknown };
  const pending: Promise<unknown>[] = [];
  runtime.EdgeRuntime = { waitUntil: (work: Promise<unknown>) => pending.push(work) };
  let finish = () => {};
  const held = new Promise<void>((resolve) => finish = resolve);
  const { answer, updates } = backend(null);
  try {
    const response = await callGateway("/notes", {}, async (request, url) => {
      if (request.method === "PATCH") await held;
      return await answer(request, url);
    });
    assertEquals(response.status, 200);
    await response.body?.cancel();
    assertEquals(updates.length, 0);
    finish();
    await Promise.all(pending);
    assertEquals(updates.length, 1);
  } finally {
    delete runtime.EdgeRuntime;
  }
});
