/**
 * Workspace search scopes, weights, ordering and matched-field labels.
 * The demo RPC mirrors the SQL in 1796913710_global_search_scopes_weights_matched_field.sql.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { DEMO_TABLES_STORAGE_KEY } from "../../lib/demo";
import { demoSupabase, reloadDemoTablesFromStorage, resetDemoTablesToSeed } from "../../lib/demoSupabase";
import { DEMO_USER_ID, buildDemoTables } from "../../lib/demoData";

type Row = Record<string, unknown>;

const iso = (day: number) => `2026-01-${String(day).padStart(2, "0")}T00:00:00.000Z`;

// Writes through persisted storage so fixtures keep their own updated_at.
async function seed(table: string, rows: Row[]) {
  const stored = localStorage.getItem(DEMO_TABLES_STORAGE_KEY);
  const tables = (stored ? JSON.parse(stored) : buildDemoTables()) as Record<string, Row[]>;
  tables[table] = [
    ...(tables[table] ?? []),
    ...rows.map((row) => ({ user_id: DEMO_USER_ID, created_at: iso(1), ...row })),
  ];
  localStorage.setItem(DEMO_TABLES_STORAGE_KEY, JSON.stringify(tables));
  expect(reloadDemoTablesFromStorage()).toBe(true);
}

async function search(query: string, extra: Row = {}, limit = 50): Promise<Row[]> {
  const { data, error } = await demoSupabase.rpc("global_search", {
    search_user_id: DEMO_USER_ID,
    search_query: query,
    limit_count: limit,
    ...extra,
  });
  expect(error).toBeNull();
  return data as Row[];
}

const ids = (rows: Row[]) => rows.map((row) => row.entity_id);

beforeEach(() => {
  localStorage.clear();
  resetDemoTablesToSeed();
});

describe("demo global_search scopes", () => {
  it("applies the entity type scope before the result limit", async () => {
    await seed("notes", [1, 2, 3].map((n) => ({
      id: `zq-note-${n}`, title: "zqterm", markdown_body: "", tags: [], updated_at: iso(10 + n),
    })));
    await seed("papers", [{
      id: "zq-paper", title: "About zqterm methods", authors: [], abstract: "", updated_at: iso(2),
    }]);
    expect(ids(await search("zqterm", {}, 3))).not.toContain("zq-paper");
    expect(ids(await search("zqterm", { p_entity_types: ["paper"] }, 3))).toEqual(["zq-paper"]);
  });

  it("scopes to a topic's linked works only", async () => {
    await seed("topics", [{ id: "zt", name: "Scope topic", updated_at: iso(1) }]);
    await seed("papers", [
      { id: "zp-linked", title: "zqtopic linked", authors: [], updated_at: iso(1) },
      { id: "zp-free", title: "zqtopic unlinked", authors: [], updated_at: iso(1) },
    ]);
    await seed("tasks", [{ id: "zk", title: "zqtopic task", completed: false, updated_at: iso(1) }]);
    await seed("topic_papers", [{ topic_id: "zt", paper_id: "zp-linked" }]);
    expect(ids(await search("zqtopic")).sort()).toEqual(["zk", "zp-free", "zp-linked"]);
    expect(ids(await search("zqtopic", { p_topic_id: "zt" }))).toEqual(["zp-linked"]);
  });

  it("bounds papers by publication year and excludes undated ones", async () => {
    const paper = (id: string, publication_date: string | null) => ({
      id, title: "zqyear study", authors: [], publication_date, updated_at: iso(1),
    });
    await seed("papers", [
      paper("y2018", "2018-06-01"), paper("y2019", "2019"), paper("y2021", "2021-12-31"),
      paper("y2022", "2022-01-01"), paper("ynone", null),
    ]);
    const scoped = await search("zqyear", { p_entity_types: ["paper"], p_published_from: 2019, p_published_to: 2021 });
    expect(ids(scoped).sort()).toEqual(["y2019", "y2021"]);
    expect(ids(await search("zqyear", { p_entity_types: ["paper"], p_published_from: 2022 })).sort())
      .toEqual(["y2022"]);
    expect(ids(await search("zqyear", { p_entity_types: ["paper"] }))).toContain("ynone");
  });

  it("filters tasks by completion state", async () => {
    await seed("tasks", [
      { id: "t-open", title: "zqtask draft", completed: false, updated_at: iso(1) },
      { id: "t-done", title: "zqtask review", completed: true, updated_at: iso(1) },
    ]);
    expect(ids(await search("zqtask")).sort()).toEqual(["t-done", "t-open"]);
    expect(ids(await search("zqtask", { p_entity_types: ["task"], p_task_state: "open" }))).toEqual(["t-open"]);
    expect(ids(await search("zqtask", { p_entity_types: ["task"], p_task_state: "completed" }))).toEqual(["t-done"]);
    const bad = await demoSupabase.rpc("global_search", {
      search_user_id: DEMO_USER_ID, search_query: "zqtask", p_task_state: "later",
    });
    expect(bad.error).toMatchObject({ code: "22023" });
  });

  it("orders by relevance or recency on request", async () => {
    await seed("notes", [
      { id: "stale-exact", title: "zqsort", markdown_body: "", tags: [], updated_at: iso(1) },
      { id: "fresh-weak", title: "other", markdown_body: "mentions zqsort once", tags: [], updated_at: iso(20) },
    ]);
    expect(ids(await search("zqsort"))).toEqual(["stale-exact", "fresh-weak"]);
    expect(ids(await search("zqsort", { p_sort: "recent" }))).toEqual(["fresh-weak", "stale-exact"]);
  });

  it("keeps equal rows in one stable order regardless of insert order", async () => {
    const rows = ["c", "a", "d", "b"].map((id) => ({
      id: `tie-${id}`, title: "zqtie", markdown_body: "", tags: [], updated_at: iso(5),
    }));
    await seed("notes", rows);
    const first = ids(await search("zqtie"));
    expect(first).toEqual(["tie-a", "tie-b", "tie-c", "tie-d"]);
    localStorage.clear();
    resetDemoTablesToSeed();
    await seed("notes", [...rows].reverse());
    expect(ids(await search("zqtie"))).toEqual(first);
  });

  it("ranks an exact title above a body that repeats the term", async () => {
    await seed("notes", [
      { id: "echo", title: "Unrelated", markdown_body: "zqweight ".repeat(40), tags: [], updated_at: iso(30) },
      { id: "title", title: "zqweight", markdown_body: "", tags: [], updated_at: iso(1) },
    ]);
    expect(ids(await search("zqweight"))).toEqual(["title", "echo"]);
  });

  it("labels the matching field and excerpts body matches", async () => {
    await seed("papers", [
      { id: "by-author", title: "Plain title", authors: ["Zqauthor Smith"], abstract: "", updated_at: iso(1) },
      {
        id: "by-body", title: "Another title", authors: [], updated_at: iso(1),
        abstract: `${"filler words ".repeat(30)}the zqbody finding appears here`,
      },
    ]);
    const rows = await search("zqauthor");
    expect(rows[0]).toMatchObject({ entity_id: "by-author", matched_field: "author" });
    const [body] = await search("zqbody");
    expect(body).toMatchObject({ entity_id: "by-body", matched_field: "body" });
    expect(String(body.snippet)).toContain("zqbody");
  });
});
