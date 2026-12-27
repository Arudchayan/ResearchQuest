import { vi } from "vitest";
import { mockSupabaseClient } from "./supabase";

/**
 * Tables that behave like the database: filters are honoured, a write that
 * matches nothing changes nothing, and every write gets a new revision. The
 * default mock accepts any filter, so it cannot tell a guarded write from an
 * unguarded one.
 */
export type Row = Record<string, unknown> & { id: string };
export interface DatabaseRequest {
  table: string;
  kind: "select" | "insert" | "update" | "upsert" | "delete";
  values?: unknown;
}
export interface Reply {
  data: unknown;
  error: { message: string; code?: string } | null;
  status?: number;
}

export const OFFLINE: Reply = { data: null, error: { message: "TypeError: Failed to fetch" }, status: 0 };
export const REJECTED: Reply = { data: null, error: { message: "rejected", code: "23514" }, status: 400 };

const compare = (a: unknown, b: unknown) => String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;

export function createDatabase(initial: Record<string, object[]> = {}) {
  const tables: Record<string, Row[]> = {};
  for (const [name, rows] of Object.entries(initial)) tables[name] = structuredClone(rows) as Row[];
  const requests: DatabaseRequest[] = [];
  let micros = 0;
  /** `now()` in the update trigger: microseconds, and never the client's value. */
  const revision = () => `2026-12-20T00:00:00.${String(++micros).padStart(6, "0")}+00:00`;
  const db = {
    tables,
    requests,
    /** Answers a request in place of the tables; return nothing to let it through. */
    intercept: undefined as ((request: DatabaseRequest) => Reply | void | Promise<Reply | void>) | undefined,
    sent: (kind: DatabaseRequest["kind"], table?: string) =>
      requests.filter((request) => request.kind === kind && (!table || request.table === table)),
    row: (table: string, id: string) => tables[table]?.find((row) => row.id === id),
    /** A write from another device. */
    edit(table: string, id: string, values: object): Row {
      const row = db.row(table, id)!;
      Object.assign(row, values, { updated_at: revision() });
      return structuredClone(row);
    },
    remove(table: string, id: string) {
      tables[table] = (tables[table] ?? []).filter((row) => row.id !== id);
    },
    from,
  };

  function from(table: string) {
    const rows = () => (tables[table] ??= []);
    const filters: ((row: Row) => boolean)[] = [];
    const order: { column: string; ascending: boolean }[] = [];
    let request: DatabaseRequest = { table, kind: "select" };
    let columns: string | undefined;
    let range = [0, Infinity];
    let ignoreDuplicates = false;
    let single: "one" | "maybe" | undefined;

    const project = (row: Row) => !columns || columns.startsWith("*") ? structuredClone(row)
      : Object.fromEntries(columns.split(",").map((name) => [name.trim(), structuredClone(row[name.trim()])]));
    const matching = () => rows().filter((row) => filters.every((test) => test(row)));

    function commit(): Row[] {
      const { kind, values } = request;
      if (kind === "update") {
        return matching().map((row) => Object.assign(row, structuredClone(values), { updated_at: revision() }));
      }
      if (kind === "delete") {
        const gone = matching();
        tables[table] = rows().filter((row) => !gone.includes(row));
        return gone;
      }
      if (kind === "insert" || kind === "upsert") {
        return [values].flat().flatMap((value) => {
          const given = structuredClone(value) as Partial<Row>;
          const existing = rows().find((row) => row.id === given.id);
          if (existing) {
            return kind === "upsert" && !ignoreDuplicates ? [Object.assign(existing, given, { updated_at: revision() })] : [];
          }
          // The trigger covers updates only, so a new row keeps a time it was given.
          const next = { id: crypto.randomUUID(), created_at: revision(), ...given, updated_at: given.updated_at ?? revision() } as Row;
          rows().push(next);
          return [next];
        });
      }
      const found = matching().sort((a, b) => order.reduce((result, { column, ascending }) =>
        result || compare(a[column], b[column]) * (ascending ? 1 : -1), 0));
      return found.slice(range[0], range[1]! + 1);
    }

    async function run(): Promise<Reply & { count?: number }> {
      requests.push(request);
      const reply = await db.intercept?.(request);
      if (reply) return reply;
      const found = commit();
      if (request.kind !== "select" && columns === undefined) return { data: null, error: null, status: 204 };
      const data = found.map(project);
      if (!single) return { data, error: null, status: 200, count: data.length };
      if (data.length === 0 && single === "one") {
        return { data: null, error: { message: "0 rows", code: "PGRST116" }, status: 406 };
      }
      return { data: data[0] ?? null, error: null, status: 200 };
    }

    const chain: Record<string, unknown> = {};
    const step = (name: string, action: (...args: never[]) => void) => {
      chain[name] = (...args: never[]) => { action(...args); return chain; };
    };
    const write = (kind: DatabaseRequest["kind"]) => (values?: unknown, options?: { ignoreDuplicates?: boolean }) => {
      request = { table, kind, values };
      ignoreDuplicates = Boolean(options?.ignoreDuplicates);
    };
    for (const kind of ["insert", "update", "upsert", "delete"] as const) step(kind, write(kind));
    step("select", (names?: string) => { columns = names ?? "*"; });
    step("eq", (column: string, value: unknown) => filters.push((row) => row[column] === value));
    step("neq", (column: string, value: unknown) => filters.push((row) => row[column] !== value));
    step("is", (column: string, value: unknown) => filters.push((row) => (row[column] ?? null) === value));
    step("in", (column: string, values: unknown[]) => filters.push((row) => values.includes(row[column])));
    step("gte", (column: string, value: unknown) => filters.push((row) => compare(row[column], value) >= 0));
    step("lte", (column: string, value: unknown) => filters.push((row) => compare(row[column], value) <= 0));
    step("order", (column: string, options?: { ascending?: boolean }) => order.push({ column, ascending: options?.ascending !== false }));
    step("limit", (count: number) => { range = [0, count - 1]; });
    step("range", (start: number, end: number) => { range = [start, end]; });
    step("abortSignal", () => {});
    // Not modelled: search, and the cursor for a page after the first.
    for (const name of ["or", "not", "ilike", "textSearch"]) step(name, () => {});
    chain.single = () => { single = "one"; return run(); };
    chain.maybeSingle = () => { single = "maybe"; return run(); };
    chain.then = (done: (value: unknown) => unknown, failed: (reason: unknown) => unknown) => run().then(done, failed);
    return chain;
  }
  return db;
}

export type Database = ReturnType<typeof createDatabase>;

/** Put `database` behind the mocked client, signed in as `userId`. */
export function installDatabase(database: Database, userId = "user-1") {
  mockSupabaseClient.from.mockImplementation(((table: string) => database.from(table)) as never);
  mockSupabaseClient.auth.getSession.mockImplementation((async () => ({
    data: { session: { user: { id: userId } } }, error: null,
  })) as never);
  mockSupabaseClient.rpc.mockImplementation(vi.fn().mockResolvedValue({ data: null, error: null }) as never);
}

/** Holds matching requests until released, in the order they were sent. */
export function holdRequests(database: Database, matches: (request: DatabaseRequest) => boolean) {
  const held: ((reply?: Reply) => void)[] = [];
  database.intercept = (request) => matches(request)
    ? new Promise<Reply | void>((resolve) => { held.push(resolve); }) : undefined;
  return held;
}
