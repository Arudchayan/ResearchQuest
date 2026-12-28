// @vitest-environment jsdom
/** Returning visitors: the replaced sample library goes, anything they changed stays. */
import { beforeEach, describe, expect, it } from "vitest";
import { DEMO_USER_ID } from "../../lib/demoData";
import previous from "../fixtures/demo-seed-previous.json";
import { DEMO_TABLES_STORAGE_KEY } from "../../lib/demo";
import { demoSupabase, reloadDemoTablesFromStorage } from "../../lib/demoSupabase";
import { isUntouchedPreviousSeed } from "../../lib/demoSeedUpgrade";

type Tables = Record<string, Record<string, unknown>[]>;
const stored = () => structuredClone(previous) as unknown as Tables;
const row = (tables: Tables, table: string, id: string) => tables[table]!.find((r) => r.id === id)!;

async function reloadWith(tables: Tables) {
  localStorage.setItem(DEMO_TABLES_STORAGE_KEY, JSON.stringify(tables));
  reloadDemoTablesFromStorage();
  const { data } = await demoSupabase.from("papers").select("*");
  return (data as { title: string }[]).map((paper) => paper.title);
}

describe("a stored demo from the previous release", () => {
  beforeEach(() => localStorage.clear());

  it("is replaced when the visitor changed nothing", async () => {
    const titles = await reloadWith(stored());

    expect(titles).toContain("Lost in the Middle: How Language Models Use Long Contexts");
    expect(localStorage.getItem(DEMO_TABLES_STORAGE_KEY)).toBeNull();
  });

  it("is replaced when only the app itself wrote to it", () => {
    const tables = stored();
    row(tables, "user_profiles", tables.user_profiles![0]!.id as string).total_xp = 9999;
    row(tables, "tasks", "task-0001").updated_at = new Date().toISOString();
    tables.research_achievements = [];

    expect(isUntouchedPreviousSeed(tables)).toBe(true);
  });

  it("is replaced despite a quest the app suggested by itself", () => {
    const tables = stored();
    tables.topic_quests!.push({ id: "quest-new", topic_id: "topic-hci", objective: 'Review and enrich "HCI"',
      target_count: 1, progress_count: 0, status: "active", due_date: "2030-01-01" });

    expect(isUntouchedPreviousSeed(tables)).toBe(true);
  });

  it("leaves other storage alone, and keeps the old records that other storage points at", async () => {
    const compose = `rq:note-draft:${DEMO_USER_ID}:compose`;
    localStorage.setItem(compose, "{}");
    localStorage.setItem("researchquest-today-draft:demo", "a task");
    expect(await reloadWith(stored())).toContain("Lost in the Middle: How Language Models Use Long Contexts");
    expect([localStorage.getItem(compose), localStorage.getItem("researchquest-today-draft:demo")])
      .toEqual(["{}", "a task"]);

    for (const [key, value] of [
      [`rq:note-draft:${DEMO_USER_ID}:note-0002`, "{}"],
      [`researchquest-today-plan:${DEMO_USER_ID}`, JSON.stringify({ state: { orderedIds: ["task-0001"] } })],
      ["researchquest-focus-timer", JSON.stringify({ state: { status: "paused" } })],
    ] as const) {
      localStorage.clear();
      localStorage.setItem(key, value);
      expect([key, isUntouchedPreviousSeed(stored())]).toEqual([key, false]);
    }
  });

  const changes: Record<string, (tables: Tables) => void> = {
    "a rescheduled task": (t) => { row(t, "tasks", "task-0002").due_date = "2030-01-01"; },
    "the anchor task rescheduled": (t) => { row(t, "tasks", "task-0001").due_date = "2030-01-01"; },
    "an edited note": (t) => { t.notes![1]!.markdown_body = `${String(t.notes![1]!.markdown_body)} mine`; },
    "a rated idea": (t) => { t.ideas![0]!.impact = 5; },
    "an archived idea": (t) => { t.ideas![0]!.archived_at = new Date().toISOString(); },
    "a saved lead": (t) => { t.feed_items = [{ id: "lead", title: "Mine" }]; },
    "a deleted paper": (t) => { t.papers!.pop(); },
    "quest progress": (t) => { row(t, "topic_quests", "quest-0001").progress_count = 2; },
    "progress on a suggested quest": (t) => {
      t.topic_quests!.push({ id: "quest-new", objective: 'Review and enrich "HCI"',
        target_count: 1, progress_count: 1, status: "completed" });
    },
    "a used rest day": (t) => { t.user_profiles![0]!.rest_days = 0; },
    "a used freeze token": (t) => { t.user_profiles![0]!.streak_freeze_tokens = 1; },
    "an activated boost": (t) => { t.user_profiles![0]!.active_boost = { type: "xp" }; },
    "a changed preference": (t) => { t.user_profiles![0]!.theme_preference = "dark"; },
    "a new collection": (t) => { t.api_keys = [{ id: "key" }]; },
  };

  it.each(Object.entries(changes))("is kept after %s", async (_name, change) => {
    const tables = stored();
    change(tables);
    const titles = await reloadWith(tables);

    expect(titles).not.toContain("Lost in the Middle: How Language Models Use Long Contexts");
    expect(localStorage.getItem(DEMO_TABLES_STORAGE_KEY)).not.toBeNull();
  });
});
