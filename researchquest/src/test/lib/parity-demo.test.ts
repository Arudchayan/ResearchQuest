/**
 * The demo client answers the reads, functions and edge functions the live
 * app uses, and says so when it cannot.
 */
import { describe, expect, it } from "vitest";
import { demoSupabase } from "../../lib/demoSupabase";
import { DEMO_USER_ID } from "../../lib/demoData";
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

describe("demo parity", () => {
  it("answers a function it does not have as PostgREST does", async () => {
    expect(await demoSupabase.rpc("no_such_function")).toEqual({
      data: null,
      error: expect.objectContaining({ code: "PGRST202", message: expect.stringContaining("no_such_function") }),
    });
  });

  it("has every function the app calls, apart from the ones demo mode does without", async () => {
    const sources = import.meta.glob(["../../**/*.{ts,tsx}", "!../../test/**"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;
    const called = new Set(Object.values(sources)
      .flatMap((source) => [...source.matchAll(/\.rpc\(([^,)]*)/g)].flatMap(([, argument]) => {
        const literal = source.match(new RegExp(`const ${argument.trim()} = ("\\w+")`))?.[1] ?? argument;
        return literal.match(/(?<=")\w+(?=")/g) ?? [argument];
      })));
    const missing: string[] = [];
    for (const name of called) {
      const { error } = await demoSupabase.rpc(name);
      if (error?.code === "PGRST202") missing.push(name);
    }
    expect(missing.sort()).toEqual([
      // No XP or badges are awarded in the demo; its profile is computed locally.
      "award_achievement_xp", "award_xp", "grant_achievements",
      // Demo backups read the tables and write the project pair directly.
      "read_backup_snapshot", "read_backup_snapshot_with_projects", "restore_project_backup_pair",
    ]);
  });

  it("keeps stored links and annotations that an idea save leaves out", async () => {
    const save = (args: Record<string, unknown>) => demoSupabase.rpc("save_idea_with_links", {
      p_user_id: DEMO_USER_ID, p_title: "Links", p_description: null, p_stage: "Seed", ...args,
    });
    const { data: created } = await save({
      p_idea_id: null, p_linked_note_ids: ["n"], p_linked_paper_ids: ["p"],
      p_details: { evidence_annotations: { n: { stance: "supports" } } },
    });
    const { data } = await save({
      p_idea_id: (created as { id: string }).id, p_title: "Renamed", p_linked_note_ids: null, p_linked_paper_ids: null,
    });
    expect(data).toMatchObject({
      title: "Renamed", linked_note_ids: ["n"], linked_paper_ids: ["p"],
      evidence_annotations: { n: { stance: "supports" } },
    });
  });

  it("supports every workspace list via .from()", async () => {
    for (const resource of ["notes", "papers", "ideas", "topics", "tasks"]) {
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

  it("returns global_search rows with the columns the app reads", async () => {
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

  it("creates an idea through save_idea_with_links", async () => {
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
    for (const name of ["fetch-paper", "deep-research"]) {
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
