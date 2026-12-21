/**
 * Loads the real dispatcher (index.ts) without opening a port, and answers its
 * Supabase calls from a function the test provides.
 */
import { _resetRateLimitBuckets } from "../_shared/rateLimit.ts";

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
  _resetRateLimitBuckets(); // rate_limit_test.ts covers the quota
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

type Row = Record<string, unknown>;

/** Splits `a,and(b,c)` on the commas that are not inside parentheses. */
function splitTerms(list: string): string[] {
  const terms: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of list) {
    if (char === "(") depth += 1;
    if (char === ")") depth -= 1;
    if (char === "," && depth === 0) {
      terms.push(current);
      current = "";
    } else current += char;
  }
  return [...terms, current];
}

function matches(row: Row, term: string): boolean {
  const group = /^(and|or)\((.*)\)$/.exec(term);
  if (group) {
    const terms = splitTerms(group[2]);
    return group[1] === "and"
      ? terms.every((part) => matches(row, part))
      : terms.some((part) => matches(row, part));
  }
  const [, column, operator, raw] = /^(\w+)\.(\w+)\.(.*)$/s.exec(term)!;
  const value = raw.replace(/^"(.*)"$/s, "$1");
  const actual = row[column] ?? null;
  if (operator === "is") return actual === null;
  if (actual === null) return false;
  if (operator === "eq") return String(actual) === value;
  if (operator === "lt") return String(actual) < value;
  if (operator === "gt") return String(actual) > value;
  if (operator === "in") return value.slice(1, -1).split(",").includes(String(actual));
  throw new Error(`Unsupported filter: ${term}`);
}

/**
 * The subset of PostgREST the entity routes use, over in-memory rows.
 * Timestamps compare as text, so fixtures use one fixed-width format.
 */
export class MemoryDatabase {
  tables: Record<string, Row[]> = {};
  audits: Row[] = [];
  apiKeyId = "00000000-0000-4000-8000-0000000000ff";
  /** Answers for `/rpc/<name>`, keyed by function name. */
  rpc: Record<string, (args: Row) => Response> = {};
  /** Revision given to the next update, as the updated_at trigger would. */
  now = () => new Date().toISOString();

  constructor(readonly scopes: string[] = ["*"]) {}

  readonly answer: Backend = async (request, url) => {
    const table = url.pathname.split("/").at(-1)!;
    if (url.pathname.endsWith("/auth/v1/user")) return json({ id: OWNER });
    if (url.pathname.includes("/rpc/")) {
      return this.rpc[table](await request.json());
    }
    if (table === "api_keys") {
      return json(request.method === "GET" ? apiKeyRow(this.scopes, this.apiKeyId) : null);
    }
    if (table === "api_key_audit") {
      this.audits.push(await request.json());
      return json(null, 201);
    }
    const rows = this.tables[table] ??= [];
    const filters = [...url.searchParams].flatMap(([name, value]) => {
      if (["select", "order", "limit", "offset", "columns"].includes(name)) return [];
      return [name === "or" ? `or${value}` : `${name}.${value}`];
    });
    let found = rows.filter((row) => filters.every((term) => matches(row, term)));

    if (request.method === "POST") {
      const now = this.now();
      found = [{
        id: crypto.randomUUID(),
        created_at: now,
        updated_at: now,
        ...await request.json(),
      }];
      rows.push(...found);
    } else if (request.method === "PATCH") {
      const patch = await request.json();
      for (const row of found) Object.assign(row, patch, { updated_at: this.now() });
    } else if (request.method === "DELETE") {
      this.tables[table] = rows.filter((row) => !found.includes(row));
    }

    for (const part of (url.searchParams.get("order") ?? "").split(",").filter(Boolean).reverse()) {
      const [column, direction] = part.split(".");
      const sign = direction === "desc" ? -1 : 1;
      found = [...found].sort((a, b) => {
        const [left, right] = [a[column] ?? null, b[column] ?? null];
        if (left === right) return 0;
        if (left === null) return 1; // every list asks for nulls last
        if (right === null) return -1;
        return left < right ? -sign : sign;
      });
    }
    const offset = Number(url.searchParams.get("offset") ?? 0);
    const limit = Number(url.searchParams.get("limit") ?? Infinity);
    found = found.slice(offset, offset + limit);
    if (!request.headers.get("accept")?.includes("vnd.pgrst.object")) return json(found);
    return found.length === 1
      ? json(found[0])
      : json({ code: "PGRST116", message: "0 rows", details: "The result contains 0 rows" }, 406);
  };
}
