/**
 * What a list read returns, on the app's path and on the API's, against the
 * columns src/types/database.ts declares. appContract.test.ts ties that file to
 * app-contract.json, which is read here.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import contract from "../../../../supabase/app-contract.json";
import { handleEntityRoute } from "../../../../supabase/functions/api/routes/entities.ts";
import { TOPIC_SELECT } from "../../hooks/useTopics";
import { readOpenTasks, readWholeList, selectLibraryRows, type LibraryResource } from "../../lib/libraryQueries";

const direct = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("../../lib/supabase", () => ({ isDemoMode: false, supabase: direct }));
vi.mock("../../../../supabase/functions/api/_shared/auth.ts", () => ({
  requireScopes: () => null,
  writeAudit: vi.fn(),
}));

type Row = Record<string, unknown> & { id: string };
const owner = "fixture-owner";
const lists: readonly LibraryResource[] = ["notes", "papers", "ideas", "tasks"];
const columnsOf = (table: keyof typeof contract.tables) => Object.keys(contract.tables[table].columns);

/** Rows that hold a value in every column, four of them tied where two pages meet. */
const stored = (table: LibraryResource | "topics", user: string, count = 102): Row[] =>
  Array.from({ length: count }, (_, index) => {
    const at = new Date(Date.UTC(2026, 0, 1) - Math.min(index, 98) * 1_000).toISOString();
    return {
      ...Object.fromEntries(columnsOf(table).map((column) => [column, `stored ${column}`])),
      id: `${user}-${String(index + 1).padStart(3, "0")}`,
      user_id: user, completed: true, created_at: at, updated_at: at, due_date: at,
    };
  });

/** Answers one query as PostgREST would, returning only the selected columns. */
function answer(input: Row[]) {
  let rows = input;
  let columns: string[] | null = null;
  let window = [0, Infinity];
  const orders: { key: string; sign: number }[] = [];
  const query = {
    select(list: string) {
      const names = list.split(",").map((name) => name.trim());
      columns = names.includes("*") ? null : names;
      return query;
    },
    eq(key: string, value: unknown) { rows = rows.filter((row) => row[key] === value); return query; },
    gt(key: string, value: string) { rows = rows.filter((row) => String(row[key]) > value); return query; },
    or(filter: string) {
      // The continuation's own grammar is covered in library-continuation.test.ts.
      const [, at, id] = /updated_at\.eq\."?([^",]+)"?,id\.gt\."?([^",)]+)/.exec(filter)!;
      rows = rows.filter((row) => String(row.updated_at) < at || (row.updated_at === at && row.id > id));
      return query;
    },
    order(key: string, { ascending }: { ascending: boolean }) { orders.push({ key, sign: ascending ? 1 : -1 }); return query; },
    range(from: number, to: number) { window = [from, to + 1]; return query; },
    limit(size: number) { window = [0, size]; return query; },
    then(done: (result: unknown) => unknown) {
      const sorted = [...rows].sort((a, b) => {
        for (const { key, sign } of orders) {
          const order = String(a[key]).localeCompare(String(b[key])) * sign;
          if (order) return order;
        }
        return 0;
      });
      const data = sorted.slice(...window).map((row) => columns
        ? Object.fromEntries(columns.map((name) => [name, row[name]])) : row);
      return Promise.resolve({ data, count: rows.length, error: null }).then(done);
    },
  };
  return query;
}

let tables: Record<string, Row[]>;
beforeEach(() => {
  tables = {};
  direct.from.mockReset().mockImplementation((table: string) => answer(tables[table]));
});

const readDirect = async (table: LibraryResource, after?: Row) => {
  const { data } = await selectLibraryRows(table, owner, after as never);
  return data as unknown as Row[];
};
const readApi = async (resource: string, offset = 0) => {
  const ctx = { userId: owner, supabaseAdmin: { from: (table: string) => answer(tables[table]) } };
  const response = await handleEntityRoute(
    ctx as unknown as Parameters<typeof handleEntityRoute>[0],
    new Request(`https://local.invalid/${resource}?offset=${offset}`), `/${resource}`, {},
  );
  return ((await response!.json()) as { data: Row[] }).data;
};

describe.each(lists)("%s", (table) => {
  it("arrive with every column the app declares, on both read paths", async () => {
    tables[table] = stored(table, owner, 1);
    const reads = [await readDirect(table), await readApi(table)];
    if (table === "tasks") {
      tables.tasks[0].completed = false;
      reads.push(await readOpenTasks(owner) as unknown as Row[]);
    }
    for (const [row] of reads) expect(Object.keys(row)).toEqual(expect.arrayContaining(columnsOf(table)));
  });

  it("page in one order for tied times, and only for their owner", async () => {
    const own = stored(table, owner);
    tables[table] = [...stored(table, "a-stranger"), ...own].reverse();
    const first = await readDirect(table);
    const pages = [[first, await readDirect(table, first[first.length - 1])], [await readApi(table), await readApi(table, 100)]];
    for (const [head, tail] of pages) {
      expect(head).toHaveLength(100);
      expect([...head, ...tail].map(({ id }) => id)).toEqual(own.map(({ id }) => id));
    }
  });
});

it("topics arrive with every column the app declares, past one server page", async () => {
  tables.topics = stored("topics", owner, 1_200);
  const rows = await readWholeList<Row>(() => direct.from("topics").select(TOPIC_SELECT).eq("user_id", owner));
  expect(rows).toHaveLength(1_200);
  expect(Object.keys(rows[0])).toEqual(expect.arrayContaining(columnsOf("topics")));
  expect(Object.keys((await readApi("topics"))[0])).toEqual(expect.arrayContaining(columnsOf("topics")));
});
