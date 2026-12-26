/**
 * Item 49 — demo parity harness.
 *
 * Contract tests asserting the demo client exposes the same surface the
 * live app uses through the gateway layer (`GATEWAY_SURFACE` in
 * lib/libraryQueries.ts): list reads per resource, the `global_search` RPC the
 * server-search path calls, the `save_idea_with_links` transaction RPC, and
 * the `fetch-paper` / `deep-research` edge functions.
 *
 * Any parity failure prints the exact op/signature mismatch so the gap is
 * actionable: `PARITY MISMATCH op=... expected=... actual=...`.
 */
import { describe, expect, it } from "vitest";
import { demoSupabase } from "../../lib/demoSupabase";
import { DEMO_USER_ID } from "../../lib/demoData";
import { GATEWAY_SURFACE } from "../../lib/libraryQueries";
import { MILESTONE_COLUMNS, PROJECT_COLUMNS } from "../../lib/researchProjects";
import { QUEST_SELECT, TOPIC_SELECT } from "../../hooks/useTopics";

function parityAssert(
  condition: unknown,
  op: string,
  expected: string,
  actual: string,
): asserts condition {
  if (!condition) {
    throw new Error(
      `PARITY MISMATCH op=${op} expected=${expected} actual=${actual}`,
    );
  }
}

describe("demo parity harness (item 49)", () => {
  it("supports every gateway list resource via .from()", async () => {
    for (const resource of GATEWAY_SURFACE.lists) {
      const { data, error } = await demoSupabase
        .from(resource)
        .select("*")
        .eq("user_id", DEMO_USER_ID)
        .order("updated_at", { ascending: false });
      expect(error).toBeNull();
      expect(Array.isArray(data)).toBe(true);
      parityAssert(
        !error,
        `list:${resource}`,
        "error=null",
        `error=${error ? String(error.message ?? error) : "null"}`,
      );
      parityAssert(
        Array.isArray(data),
        `list:${resource}`,
        "data=[] (array)",
        `data=${typeof data}`,
      );
    }
  });

  it("global_search treats quoted text as an exact phrase", async () => {
    const { data: notes } = await demoSupabase
      .from("notes")
      .select("*")
      .eq("user_id", DEMO_USER_ID);
    const note = (notes as Array<Record<string, unknown>>).find((row) =>
      /\w+\s+\w+/.test(String(row.markdown_body ?? "")),
    );
    expect(note).toBeTruthy();
    const [first, second] = String(note?.markdown_body)
      .toLowerCase()
      .match(/[a-z]{4,}\s+[a-z]{4,}/)![0]
      .split(/\s+/);
    const search = async (query: string) =>
      ((await demoSupabase.rpc("global_search", {
        search_user_id: DEMO_USER_ID,
        search_query: query,
        limit_count: 50,
      })).data as Array<Record<string, unknown>>).map((row) => row.entity_id);

    expect(await search(`"${first} ${second}"`)).toContain(note?.id);
    expect(await search(`"${second} ${first}"`)).not.toContain(note?.id);
    // Unquoted words stay order-insensitive.
    expect(await search(`${second} ${first}`)).toContain(note?.id);
  });

  it("global_search rejects embedded or cross-field phrases and unclosed quotes", async () => {
    const fixtures = [
      { id: "quoted-exact", title: "Observation log", markdown_body: "A (field note)." },
      { id: "quoted-embedded", title: "battlefield notebook", markdown_body: "" },
      { id: "quoted-split", title: "note arrived", markdown_body: "field" },
      { id: "quoted-hyphen", title: "Follow-up", markdown_body: "A field-note." },
    ];
    const ids = fixtures.map(({ id }) => id);
    try {
      const { error } = await demoSupabase.from("notes").insert(
        fixtures.map((fixture) => ({ ...fixture, user_id: DEMO_USER_ID })),
      );
      expect(error).toBeNull();
      const fixtureHits = async (search_query: string) => {
        const { data, error: searchError } = await demoSupabase.rpc("global_search", {
          search_user_id: DEMO_USER_ID,
          search_query,
          limit_count: 50,
        });
        expect(searchError).toBeNull();
        return (data as Array<{ entity_id: string }>)
          .map(({ entity_id }) => entity_id)
          .filter((id) => ids.includes(id));
      };
      expect(await fixtureHits('"field note"')).toEqual(["quoted-exact"]);
      expect(await fixtureHits('"field-note"')).toEqual(["quoted-hyphen"]);
      expect(await fixtureHits('"field note')).toEqual([]);
    } finally {
      await demoSupabase.from("notes").delete().in("id", ids);
    }
  });

  it("global_search matches note tags", async () => {
    const { data: notes } = await demoSupabase
      .from("notes")
      .select("*")
      .eq("user_id", DEMO_USER_ID);
    const tagged = (notes as Array<Record<string, unknown>>).find(
      (row) => Array.isArray(row.tags) && row.tags.length > 0,
    );
    if (!tagged) return;
    const tag = String((tagged.tags as unknown[])[0]);
    const { data } = await demoSupabase.rpc("global_search", {
      search_user_id: DEMO_USER_ID,
      search_query: tag,
      limit_count: 50,
    });
    expect((data as Array<Record<string, unknown>>).map((row) => row.entity_id)).toContain(tagged.id);
  });

  it("exposes global_search with the exact server RPC signature", async () => {
    const spec = GATEWAY_SURFACE.rpc.find((entry) => entry.name === "global_search");
    parityAssert(
      !!spec,
      "rpc:global_search",
      "spec present in GATEWAY_SURFACE",
      "spec missing",
    );
    expect([...(spec?.args ?? [])]).toEqual([
      "search_user_id",
      "search_query",
      "limit_count",
      "p_entity_types",
      "p_task_state",
      "p_topic_id",
      "p_published_from",
      "p_published_to",
      "p_sort",
    ]);

    const { data, error } = await demoSupabase.rpc("global_search", {
      search_user_id: DEMO_USER_ID,
      search_query: "RAG",
      limit_count: 5,
    });
    parityAssert(
      !error,
      "rpc:global_search",
      "error=null",
      `error=${error ? String((error as { message?: string }).message ?? error) : "null"}`,
    );
    parityAssert(
      Array.isArray(data) && data.length > 0,
      "rpc:global_search",
      "data=[>=1 match for 'RAG']",
      `data=${JSON.stringify(data)}`,
    );
    const noteHit = (data as Array<Record<string, unknown>>).find(
      (row) => row.entity_type === "note",
    );
    parityAssert(
      !!noteHit,
      "rpc:global_search",
      "entity_type=note present",
      `rows=${JSON.stringify(data)}`,
    );
    for (const key of [
      "entity_type",
      "entity_id",
      "title",
      "snippet",
      "rank",
      "updated_at",
      "matched_field",
    ]) {
      parityAssert(
        noteHit != null && key in (noteHit as Record<string, unknown>),
        "rpc:global_search",
        `row has column ${key}`,
        `row=${JSON.stringify(noteHit)}`,
      );
    }
  });

  it("honours limit_count and empty/other-user queries", async () => {
    const limited = await demoSupabase.rpc("global_search", {
      search_user_id: DEMO_USER_ID,
      search_query: "RAG",
      limit_count: 1,
    });
    expect(limited.error).toBeNull();
    expect((limited.data as unknown[]).length).toBeLessThanOrEqual(1);

    const empty = await demoSupabase.rpc("global_search", {
      search_user_id: DEMO_USER_ID,
      search_query: "   ",
      limit_count: 5,
    });
    expect(empty.error).toBeNull();
    expect(empty.data).toEqual([]);

    const foreign = await demoSupabase.rpc("global_search", {
      search_user_id: "00000000-0000-4000-8000-000000000000",
      search_query: "RAG",
      limit_count: 5,
    });
    expect(foreign.error).toMatchObject({
      message: "permission denied",
      code: "42501",
    });
    expect(foreign.data).toBeNull();
  });

  it("keeps save_idea_with_links parity with the exact arg signature", async () => {
    const spec = GATEWAY_SURFACE.rpc.find(
      (entry) => entry.name === "save_idea_with_links",
    );
    expect([...(spec?.args ?? [])]).toEqual([
      "p_idea_id",
      "p_user_id",
      "p_title",
      "p_description",
      "p_stage",
      "p_linked_note_ids",
      "p_linked_paper_ids",
      "p_stage_reason",
      "p_details",
    ]);

    const { data, error } = await demoSupabase.rpc("save_idea_with_links", {
      p_idea_id: null,
      p_user_id: DEMO_USER_ID,
      p_title: "Parity probe idea",
      p_description: "Created by the parity harness.",
      p_stage: "Seed",
      p_linked_note_ids: [],
      p_linked_paper_ids: [],
    });
    parityAssert(
      !error,
      "rpc:save_idea_with_links",
      "error=null",
      `error=${error ? String((error as { message?: string }).message ?? error) : "null"}`,
    );
    parityAssert(
      !!data && (data as { id?: unknown }).id != null,
      "rpc:save_idea_with_links",
      "data={id,...}",
      `data=${JSON.stringify(data)}`,
    );
  });

  it("keeps edge-function parity for fetch-paper and deep-research", async () => {
    for (const name of GATEWAY_SURFACE.functions) {
      const result =
        name === "fetch-paper"
          ? await demoSupabase.functions.invoke(name, {
              body: { query: "transformer", rows: 1 },
            })
          : await demoSupabase.functions.invoke(name, {
              body: { query: "attention mechanisms" },
            });
      expect(result.error).toBeNull();
      expect(result.data).not.toBeNull();
      parityAssert(
        !result.error,
        `functions:${name}`,
        "error=null",
        `error=${JSON.stringify(result.error)}`,
      );
      parityAssert(
        result.data != null,
        `functions:${name}`,
        "data=<payload>",
        "data=null",
      );
    }
  });
});

// The select strings come from the client, so a renamed or aliased field there
// has to be reflected here and in the demo projection.
describe("demo projection contracts", () => {
  const columns = (list: string) => list.split(",").sort();
  const TOPIC_KEYS = columns("id,user_id,name,description,created_at,updated_at");
  const read = async (table: string, select: string) => {
    const { data, error } = await demoSupabase.from(table).select(select).eq("user_id", DEMO_USER_ID);
    expect(error).toBeNull();
    const rows = data as Array<Record<string, unknown>>;
    expect(rows.length, `PARITY MISMATCH op=select:${table} has no seeded rows`).toBeGreaterThan(0);
    return rows;
  };
  const expectKeys = (op: string, row: object, keys: string[]) =>
    expect(Object.keys(row).sort(), `PARITY MISMATCH op=${op}`).toEqual([...keys].sort());

  it.each([
    ["research_projects", PROJECT_COLUMNS],
    ["research_milestones", MILESTONE_COLUMNS],
  ])("returns exactly the listed %s columns", async (table, select) => {
    expect.hasAssertions();
    if (table === "research_milestones") await demoSupabase.from(table).insert({ user_id: DEMO_USER_ID, title: "probe" });
    for (const row of await read(table, select)) expectKeys(`select:${table}`, row, columns(select));
  });

  it("embeds one link count per topic relation", async () => {
    const topics = await read("topics", TOPIC_SELECT);
    for (const relation of ["topic_notes", "topic_papers", "topic_ideas"]) {
      const links = await read(relation, "topic_id");
      for (const topic of topics) {
        expectKeys("select:topics", topic, [...TOPIC_KEYS, "topic_notes", "topic_papers", "topic_ideas"]);
        expect(topic[relation], `PARITY MISMATCH op=select:topics(${relation})`)
          .toEqual([{ count: links.filter((link) => link.topic_id === topic.id).length }]);
      }
    }
  });

  it("embeds the quest topic as one object", async () => {
    for (const quest of await read("topic_quests", QUEST_SELECT)) {
      expect(quest.topics, "PARITY MISMATCH op=select:topic_quests(topics)").toBeTruthy();
      expectKeys("select:topic_quests(topics)", quest.topics as object, ["id", "name", "updated_at"]);
    }
  });
});
