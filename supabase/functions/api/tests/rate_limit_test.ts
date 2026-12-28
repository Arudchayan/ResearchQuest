import { deepStrictEqual as assertEquals } from "node:assert/strict";
import { getOpenApiDocument } from "../_shared/openapi.ts";
import { buildCorsHeaders } from "../_shared/cors.ts";
import { apiKeyRow, type Backend, callGateway, captureLogs, json, OWNER } from "./gateway_harness.ts";
import {
  _resetRateLimits,
  checkRateLimit,
  consumeRateLimit,
  databaseLimits,
  type SharedLimits,
  throttledHeaders,
} from "../../_shared/rateLimit.ts";

const START = Date.UTC(2026, 0, 1, 12, 0, 0, 400);

/** Runs `body` with Date.now() pinned to a clock the test advances. */
async function withClock(
  body: (clock: { now: number }) => Promise<void> | void,
): Promise<void> {
  const clock = { now: START };
  const realNow = Date.now;
  Date.now = () => clock.now;
  _resetRateLimits();
  try {
    await body(clock);
  } finally {
    Date.now = realNow;
    _resetRateLimits();
  }
}

function gateway(limit: number): Response {
  const result = checkRateLimit("key:fixture", limit, 60_000);
  return result.allowed
    ? new Response("ok")
    : new Response(null, { status: 429, headers: throttledHeaders(result) });
}

Deno.test("Retry-After and reset describe the same moment of the active window", () =>
  withClock((clock) => {
    gateway(2);
    clock.now += 20_000;
    gateway(2);
    clock.now += 15_250;

    const blocked = gateway(2);
    assertEquals(blocked.status, 429);
    // The oldest request (START) leaves the window at START + 60s, and
    // 24.75s of that remain.
    assertEquals(blocked.headers.get("Retry-After"), "25");
    assertEquals(
      blocked.headers.get("X-RateLimit-Reset"),
      String(Math.ceil((START + 60_000) / 1000)),
    );
    assertEquals(blocked.headers.get("X-RateLimit-Remaining"), "0");
  }));

Deno.test("a sample client that waits for Retry-After is served on its next request", () =>
  withClock((clock) => {
    for (let i = 0; i < 3; i += 1) {
      gateway(3);
      clock.now += 1_700;
    }
    const waits: number[] = [];
    let response = gateway(3);
    while (response.status === 429) {
      const seconds = Number(response.headers.get("Retry-After"));
      waits.push(seconds);
      clock.now += seconds * 1000;
      response = gateway(3);
    }
    assertEquals(response.status, 200);
    assertEquals(waits, [55]);
  }));

Deno.test("a client that waits until X-RateLimit-Reset is served too, and one second earlier is not", () =>
  withClock((clock) => {
    gateway(1);
    const reset = Number(gateway(1).headers.get("X-RateLimit-Reset"));
    clock.now = (reset - 1) * 1000;
    assertEquals(gateway(1).status, 429);
    clock.now = reset * 1000;
    assertEquals(gateway(1).status, 200);
  }));

Deno.test("Retry-After never tells a caller to retry immediately", () => {
  const spent = { allowed: false, limit: 1, remaining: 0, resetAt: START };
  assertEquals(throttledHeaders(spent, START)["Retry-After"], "1");
});

Deno.test("cross-origin callers can read the cooldown headers", () => {
  const exposed = buildCorsHeaders(new Request("https://gateway.example"))[
    "Access-Control-Expose-Headers"
  ].split(", ");
  assertEquals(
    ["Retry-After", "X-RateLimit-Reset"].every((name) => exposed.includes(name)),
    true,
  );
});

Deno.test("the contract documents 429 on exactly the authenticated operations", () => {
  const paths = getOpenApiDocument("https://example.com").paths as Record<
    string,
    Record<string, { security: unknown[]; responses: Record<string, unknown> }>
  >;
  for (const item of Object.values(paths)) {
    for (const operation of Object.values(item)) {
      assertEquals(
        "429" in operation.responses,
        operation.security.length > 0,
      );
    }
  }
});

/** One count for every instance, as the database keeps it. */
function sharedCounter() {
  const used = new Map<string, number>();
  let asked = 0;
  const shared: SharedLimits = (key, limit, windowMs) => {
    asked += 1;
    used.set(key, (used.get(key) ?? 0) + 1);
    const count = used.get(key)!;
    return Promise.resolve({
      allowed: count <= limit,
      remaining: Math.max(0, limit - count),
      resetAt: START + windowMs,
    });
  };
  return { shared, asked: () => asked };
}

Deno.test("a limit holds across instances", () =>
  withClock(async () => {
    const { shared } = sharedCounter();
    const outcomes: boolean[] = [];
    for (let request = 0; request < 5; request += 1) {
      _resetRateLimits(); // the next request reaches a fresh instance
      outcomes.push((await consumeRateLimit(shared, "key:a", 3, 60_000)).allowed);
    }
    assertEquals(outcomes, [true, true, true, false, false]);
  }));

Deno.test("an instance told that a caller is over the limit does not ask again until the window ends", () =>
  withClock(async (clock) => {
    const { shared, asked } = sharedCounter();
    for (let request = 0; request < 2; request += 1) {
      _resetRateLimits();
      await consumeRateLimit(shared, "key:a", 1, 60_000);
    }
    assertEquals(asked(), 2);
    clock.now = START + 59_000;
    const refused = await consumeRateLimit(shared, "key:a", 1, 60_000);
    assertEquals([refused.allowed, throttledHeaders(refused)["Retry-After"]], [false, "1"]);
    assertEquals(asked(), 2);
    clock.now = START + 60_000;
    await consumeRateLimit(shared, "key:a", 1, 60_000);
    assertEquals(asked(), 3);
  }));

/** A database whose `rpc` gives `answer`, and the arguments of every call to it. */
function database(answer: () => { data: unknown; error: unknown }) {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const limits = databaseLimits(() => ({
    rpc: (name, args) => {
      calls.push({ name, args });
      return { abortSignal: () => Promise.resolve(answer()) };
    },
  }));
  return { calls, limits };
}

for (const [situation, answer] of Object.entries({
  "the function is not deployed": () => ({ data: null, error: { code: "PGRST202" } }),
  "the answer has another shape": () => ({ data: [], error: null }),
  "the client cannot be created": () => {
    throw new Error("Missing SUPABASE_SERVICE_ROLE_KEY");
  },
})) {
  Deno.test(`an instance counts for itself when ${situation}, and asks again after 30 seconds`, () =>
    withClock(async (clock) => {
      const { calls, limits } = database(answer);
      const { result, logs } = await captureLogs(async () => {
        const outcomes: boolean[] = [];
        for (let request = 0; request < 3; request += 1) {
          outcomes.push((await consumeRateLimit(limits, "key:a", 2, 60_000)).allowed);
        }
        return outcomes;
      });
      assertEquals(result, [true, true, false]);
      assertEquals(calls.length, 1);
      assertEquals(logs.filter((line) => line.includes("shared_limits_unavailable")).length, 1);
      clock.now += 30_000;
      await captureLogs(() => consumeRateLimit(limits, "key:b", 2, 60_000));
      assertEquals(calls.length, 2);
    }));
}

type Count = { p_key: string; p_limit: number; p_window_seconds: number };

/** A gateway whose database knows no API key except `rq_good`'s, and refuses `over`. */
function gatewayBackend(over: (count: Count) => boolean = () => false) {
  const counted: Count[] = [];
  const answer: Backend = async (request, url) => {
    if (url.pathname.endsWith("/rpc/consume_request_limit")) {
      const count: Count = await request.json();
      counted.push(count);
      return json({ allowed: !over(count), remaining: 0, reset_after_seconds: 42 });
    }
    if (url.pathname.endsWith("/auth/v1/user")) return json({ id: OWNER });
    if (url.pathname.endsWith("/api_keys")) {
      if (request.method !== "GET") return json(null);
      return url.searchParams.get("key_hash") === `eq.${GOOD_KEY_HASH}`
        ? json(apiKeyRow(["notes:read"], "key-1"))
        : json(null);
    }
    return json([]);
  };
  return { answer, counted };
}

const GOOD_KEY_HASH = [...new Uint8Array(
  await crypto.subtle.digest("SHA-256", new TextEncoder().encode("rq_good")),
)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

async function status(response: Response): Promise<number> {
  await response.body?.cancel();
  return response.status;
}

Deno.test("API keys and app sessions are counted in the database under their own limits", async () => {
  const { answer, counted } = gatewayBackend();
  for (const token of ["rq_good", "session-jwt"]) {
    await status(await callGateway("/notes", { headers: { Authorization: `Bearer ${token}` } }, answer));
  }
  assertEquals(counted, [
    { p_key: "key:key-1", p_limit: 60, p_window_seconds: 60 },
    { p_key: `session:${OWNER}`, p_limit: 300, p_window_seconds: 60 },
  ]);
});

Deno.test("a caller over the shared limit is told when to come back", async () => {
  const { answer } = gatewayBackend(() => true);
  for (const token of ["rq_good", "session-jwt"]) {
    const { result } = await captureLogs(() =>
      callGateway("/notes", { headers: { Authorization: `Bearer ${token}` } }, answer)
    );
    assertEquals(result.headers.get("Retry-After"), "42");
    assertEquals(await status(result), 429);
  }
});

/** Sends requests to one gateway that keeps its counts between them. */
function sender() {
  const { answer, counted } = gatewayBackend();
  _resetRateLimits();
  const send = (headers: Record<string, string>, token = "rq_wrong") =>
    captureLogs(() =>
      callGateway("/notes", { headers: { Authorization: `Bearer ${token}`, ...headers } }, answer, {
        keepLimits: true,
      }).then(status)
    ).then(({ result }) => result);
  const refuse = async (times: number, headers: Record<string, string>) => {
    for (let request = 0; request < times; request += 1) assertEquals(await send(headers), 401);
  };
  const networks = () =>
    new Set(counted.map((count) => count.p_key).filter((key) => key.startsWith("rejected-keys:")));
  return { send, refuse, networks };
}

Deno.test("refused keys from one address are throttled, a valid key from it is not", async () => {
  const { send, refuse, networks } = sender();
  const shared = { "cf-connecting-ip": "192.0.2.1" };
  await refuse(30, shared);
  assertEquals(await send(shared), 429);
  assertEquals(await send(shared, "rq_good"), 200);
  assertEquals(await send({ "cf-connecting-ip": "192.0.2.2" }), 401);
  assertEquals(networks().size, 2);
  assertEquals([...networks()].some((key) => key.includes("192.0.2")), false);
});

Deno.test("an address named only by the caller counts for nobody", async () => {
  const { refuse, networks } = sender();
  await refuse(31, { "x-forwarded-for": "192.0.2.1" });
  assertEquals(networks().size, 0);
});

Deno.test("IPv6 addresses share a count within their /64", async () => {
  const { send, refuse, networks } = sender();
  await refuse(15, { "cf-connecting-ip": "2001:db8::1" });
  await refuse(15, { "cf-connecting-ip": "2001:0DB8:0:0:ffff:1:2:3" });
  assertEquals(await send({ "cf-connecting-ip": "2001:db8::9:1" }), 429);
  assertEquals(await send({ "cf-connecting-ip": "2001:db8:0:1::1" }), 401);
  await refuse(1, { "cf-connecting-ip": "::ffff:192.0.2.1" });
  await refuse(1, { "cf-connecting-ip": "192.0.2.1" });
  assertEquals(networks().size, 3);
});

Deno.test("a database that cannot look a key up is not a refused key", async () => {
  const { answer, counted } = gatewayBackend();
  const { result } = await captureLogs(() =>
    callGateway("/notes", { headers: { "cf-connecting-ip": "192.0.2.3" } }, (request, url) =>
      url.pathname.endsWith("/api_keys") ? json({ message: "down" }, 500) : answer(request, url))
  );
  assertEquals(await status(result), 500);
  assertEquals(counted, []);
});
