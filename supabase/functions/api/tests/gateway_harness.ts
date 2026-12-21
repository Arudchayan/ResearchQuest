/**
 * Loads the real dispatcher (index.ts) without opening a port, and answers its
 * Supabase calls from a function the test provides.
 */
export type Backend = (request: Request, url: URL) => Promise<Response> | Response;

export const OWNER = "00000000-0000-4000-8000-000000000001";
export const GATEWAY = "https://gateway.example/functions/v1/api/v1";

export const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });

let backend: Backend = () => json({ message: "no backend installed" }, 500);
let loaded: Promise<(request: Request) => Promise<Response>> | null = null;

function load(): Promise<(request: Request) => Promise<Response>> {
  loaded ??= (async () => {
    Deno.env.set("SUPABASE_URL", "https://fixture.example");
    Deno.env.set("SUPABASE_ANON_KEY", "synthetic-anon-key");
    Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "synthetic-service-key");
    globalThis.fetch = async (input, init) => {
      const request = new Request(input, init);
      return await backend(request, new URL(request.url));
    };
    const serve = Deno.serve;
    let handler: ((request: Request) => Promise<Response>) | null = null;
    Deno.serve = ((fn: typeof handler) => {
      handler = fn;
    }) as unknown as typeof Deno.serve;
    try {
      await import("../index.ts");
    } finally {
      Deno.serve = serve;
    }
    return handler!;
  })();
  return loaded;
}

/** Answers the api_keys lookup for a synthetic key holding `scopes`. */
export function apiKeyRow(scopes: string[], id: string = crypto.randomUUID()) {
  return { id, user_id: OWNER, scopes, expires_at: null, revoked_at: null };
}

export async function callGateway(
  path: string,
  init: RequestInit,
  answer: Backend,
): Promise<Response> {
  const handler = await load();
  backend = answer;
  const headers = new Headers(init.headers);
  if (!headers.has("Authorization")) {
    headers.set("Authorization", "Bearer rq_synthetic");
  }
  return await handler(new Request(GATEWAY + path, { ...init, headers }));
}

/** Runs `body` while collecting everything written to the console. */
export async function captureLogs<T>(
  body: () => Promise<T>,
): Promise<{ result: T; logs: string[] }> {
  const logs: string[] = [];
  const real = { error: console.error, warn: console.warn, log: console.log };
  const record = (...args: unknown[]) => {
    logs.push(args.map((arg) => typeof arg === "string" ? arg : Deno.inspect(arg)).join(" "));
  };
  Object.assign(console, { error: record, warn: record, log: record });
  try {
    return { result: await body(), logs };
  } finally {
    Object.assign(console, real);
  }
}
