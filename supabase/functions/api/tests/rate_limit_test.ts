import { deepStrictEqual as assertEquals } from "node:assert/strict";
import { getOpenApiDocument } from "../_shared/openapi.ts";
import { buildCorsHeaders } from "../_shared/cors.ts";
import {
  _resetRateLimitBuckets,
  checkRateLimit,
  throttledHeaders,
} from "../_shared/rateLimit.ts";

const START = Date.UTC(2026, 0, 1, 12, 0, 0, 400);

/** Runs `body` with Date.now() pinned to a clock the test advances. */
async function withClock(
  body: (clock: { now: number }) => Promise<void> | void,
): Promise<void> {
  const clock = { now: START };
  const realNow = Date.now;
  Date.now = () => clock.now;
  _resetRateLimitBuckets();
  try {
    await body(clock);
  } finally {
    Date.now = realNow;
    _resetRateLimitBuckets();
  }
}

function gateway(limit: number): Response {
  const result = checkRateLimit("key:fixture", limit);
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
