import { describe, expect, it, vi } from "vitest";
import { handleEntityRoute } from "../../../../supabase/functions/api/routes/entities.ts";
import {
  listWithGatewayFallback,
  selectLibraryRows,
  type GatewayListResource,
} from "../../lib/libraryQueries";

const directFrom = vi.hoisted(() => vi.fn());
vi.mock("../../lib/supabase", () => ({
  isDemoMode: false,
  supabase: { from: directFrom },
}));
vi.mock("../../../../supabase/functions/api/_shared/auth.ts", () => ({
  requireScopes: () => null,
  writeAudit: vi.fn(),
}));

const owner = "fixture-owner";
const root = "https://local.invalid";
const wanted = Array.from({ length: 102 }, (_, index) =>
  `row-${String(index + 1).padStart(3, "0")}`,
);
type FixtureRow = { id: string; user_id: string; updated_at: string; title: string };
const own: FixtureRow[] = wanted.map((id, i) => ({
  id,
  user_id: owner,
  title: id,
  // Four records have the same timestamp where the two pages meet.
  updated_at: new Date(Date.UTC(2026, 0, 1) - Math.min(i, 98) * 1_000).toISOString(),
}));
const foreign: FixtureRow[] = [
  { id: "foreign-new", title: "Foreign", user_id: "other", updated_at: "2027-01-01T00:00:00Z" },
  { id: "foreign-tie", title: "Foreign", user_id: "other", updated_at: own[98].updated_at },
];

function fixtureQuery(input: FixtureRow[]) {
  let rows = input;
  const orders: { key: keyof FixtureRow; ascending: boolean }[] = [];
  let first = 0;
  let last = Infinity;
  const db = {
    select: () => db,
    eq(key: keyof FixtureRow, value: string) {
      rows = rows.filter((row) => row[key] === value);
      return db;
    },
    order(key: keyof FixtureRow, opts: { ascending: boolean }) {
      orders.push({ key, ascending: opts.ascending });
      return db;
    },
    range(from: number, to: number) {
      first = from;
      last = to;
      return db;
    },
    then(resolve: (result: { data: FixtureRow[]; error: null }) => unknown) {
      const sorted = [...rows].sort((a, b) => {
        for (const { key, ascending } of orders) {
          const diff = a[key].localeCompare(b[key]);
          if (diff) return ascending ? diff : -diff;
        }
        return 0;
      });
      return Promise.resolve({ data: sorted.slice(first, last + 1), error: null }).then(resolve);
    },
  };
  return db;
}

const resources: readonly Exclude<GatewayListResource, "tasks">[] = ["notes", "papers", "ideas"];
describe("library window parity across the real Edge route and direct fallback", () => {
  it.each(resources)("keeps tied %s in one deterministic order and isolates the owner", async (resource) => {
    const edgeFrom = vi.fn(() => fixtureQuery([...own].reverse().concat(foreign)));
    directFrom.mockReset().mockImplementation(() => fixtureQuery(foreign.concat(own)));
    const ctx = {
      userId: owner,
      supabaseAdmin: { from: edgeFrom },
    } as unknown as Parameters<typeof handleEntityRoute>[0];
    const edgeFetch = vi.fn(async (url: string) => {
      const result = await handleEntityRoute(ctx, new Request(url), `/${resource}`, {});
      if (!result) throw new Error("No matching Edge route");
      return result;
    });
    const offlineFetch = vi.fn(async () => { throw new TypeError("offline"); });
    const via = (off: boolean, offset: number) =>
      listWithGatewayFallback<FixtureRow>(
        resource,
        { baseUrl: root, accessToken: "fixture", fetchFn: off ? offlineFetch : edgeFetch, limit: 100, offset },
        async () => {
          const { data, error } = await selectLibraryRows(resource, owner, { limit: 100, offset });
          if (error) throw error;
          return data;
        },
      );

    const pages = await Promise.all([via(false, 0), via(false, 100), via(true, 0), via(true, 100)]);
    expect(pages.map(({ source }) => source)).toEqual(["gateway", "gateway", "direct", "direct"]);
    for (const [index, { data }] of pages.entries()) {
      expect(data.map(({ id }) => id)).toEqual(index % 2 ? wanted.slice(100) : wanted.slice(0, 100));
      expect(data.every(({ user_id }) => user_id === owner)).toBe(true);
    }
    expect(edgeFrom).toHaveBeenCalledTimes(2);
    expect(directFrom).toHaveBeenCalledTimes(2);
  });
});
