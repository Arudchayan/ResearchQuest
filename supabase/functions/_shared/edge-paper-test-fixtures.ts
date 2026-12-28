import { deepStrictEqual, strictEqual } from "node:assert/strict";
import type { EdgePaperDependencies } from "./edge-paper-dependencies.ts";
import type { SharedLimits } from "./rateLimit.ts";

type Handler = (
  request: Request,
  deps: EdgePaperDependencies,
) => Promise<Response>;

export const appOrigin = "https://research.example";
const acceptedAuthorization = "Bearer fixture";

export function fixture(
  handler: Handler,
  respond: (url: URL, init?: RequestInit) => Response | Promise<Response> =
    () => {
      throw new Error("Unexpected provider call");
    },
  env: Record<string, string> = {},
  /** By default the database has no shared limits yet, so each instance counts alone. */
  sharedLimits: SharedLimits = () => Promise.resolve(null),
) {
  const calls: URL[] = [];
  const authorizations: string[] = [];
  const owner = crypto.randomUUID();
  const deps: EdgePaperDependencies = {
    authenticate(authorization) {
      authorizations.push(authorization);
      return Promise.resolve(
        authorization === acceptedAuthorization ? owner : null,
      );
    },
    async fetch(input, init) {
      const url = new URL(String(input));
      calls.push(url);
      return await respond(url, init);
    },
    readEnv: (name) => name === "ALLOWED_ORIGINS" ? appOrigin : env[name],
    sharedLimits,
  };
  const send = (
    body?: unknown,
    options: { method?: string; authorization?: string | null } = {},
  ) => {
    const headers = new Headers({
      Origin: appOrigin,
      "Content-Type": "application/json",
    });
    const authorization = options.authorization === undefined
      ? acceptedAuthorization
      : options.authorization;
    if (authorization) headers.set("Authorization", authorization);
    return handler(
      new Request("https://edge.example/fixture", {
        method: options.method ?? "POST",
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      deps,
    );
  };
  return { calls, authorizations, send };
}

export async function assertError(
  result: Response,
  status: number,
  code: string,
): Promise<void> {
  strictEqual(result.status, status);
  strictEqual(result.headers.get("content-type"), "application/json");
  const payload = await result.json();
  strictEqual(payload.error.code, code);
  strictEqual(typeof payload.error.message, "string");
  strictEqual(Object.hasOwn(payload, "data"), false);
}

export function testRequestBoundary(
  name: string,
  handler: Handler,
  budget: number,
  validBody: Record<string, string>,
  successResponse: () => Response,
) {
  Deno.test(`${name}: CORS preflight does not authenticate or call providers`, async () => {
    const f = fixture(handler);
    const result = await f.send(undefined, {
      method: "OPTIONS",
      authorization: null,
    });
    strictEqual(result.status, 200);
    strictEqual(result.headers.get("access-control-allow-origin"), appOrigin);
    strictEqual(result.headers.get("vary"), "Origin");
    strictEqual(await result.text(), "");
    deepStrictEqual(f.authorizations, []);
    deepStrictEqual(f.calls, []);
  });

  Deno.test(`${name}: missing authorization never calls the auth adapter or provider`, async () => {
    const f = fixture(handler);
    await assertError(
      await f.send(validBody, { authorization: null }),
      401,
      "UNAUTHORIZED",
    );
    deepStrictEqual(f.authorizations, []);
    deepStrictEqual(f.calls, []);
  });

  Deno.test(`${name}: invalid token never reaches a provider`, async () => {
    const f = fixture(handler);
    const rejected = "Bearer invalid-fixture";
    await assertError(
      await f.send(validBody, { authorization: rejected }),
      401,
      "UNAUTHORIZED",
    );
    deepStrictEqual(f.authorizations, [rejected]);
    deepStrictEqual(f.calls, []);
  });

  Deno.test(`${name}: a full budget yields Retry-After and no extra provider read`, async () => {
    const f = fixture(handler, successResponse);
    for (let index = 0; index < budget; index++) {
      const result = await f.send(validBody);
      strictEqual(result.status, 200);
      await result.json();
    }
    const blocked = await f.send(validBody);
    const retryAfter = Number(blocked.headers.get("retry-after"));
    await assertError(blocked, 429, "RATE_LIMITED");
    strictEqual(
      Number.isInteger(retryAfter) && retryAfter > 0 && retryAfter <= 60,
      true,
    );
    strictEqual(f.calls.length, budget);

    const otherOwner = fixture(handler, successResponse);
    const allowed = await otherOwner.send(validBody);
    strictEqual(allowed.status, 200);
    await allowed.json();
    strictEqual(otherOwner.calls.length, 1);
  });
}
