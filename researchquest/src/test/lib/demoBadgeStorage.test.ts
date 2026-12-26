import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_TABLES_STORAGE_KEY } from "../../lib/demo";
import { demoSupabase, readDemoBadges, reloadDemoTablesFromStorage, resetDemoTablesToSeed } from "../../lib/demoSupabase";

const ownerA = "synthetic-owner-a";
const ownerB = "synthetic-owner-b";
const makeTask = (user_id: string, index: number) => ({
  id: `${user_id}-task-${index}`, user_id, completed: index !== 24,
});

describe("local demo badge storage", () => {
  beforeEach(() => {
    localStorage.setItem(DEMO_TABLES_STORAGE_KEY, JSON.stringify({
      tasks: [
        ...Array.from({ length: 25 }, (_, i) => makeTask(ownerA, i)),
        { ...makeTask(ownerB, 0), completed: true },
      ],
      notes: [],
      research_achievements: [{ user_id: ownerA, achievement_type: "task_warrior", xp_awarded: 500 }],
      xp_activities: [],
    }));
  });
  afterEach(() => {
    localStorage.removeItem(DEMO_TABLES_STORAGE_KEY);
    resetDemoTablesToSeed();
    vi.unstubAllGlobals();
  });

  it("derives the threshold from a real local task update and survives reload without an award write", async () => {
    const fetch = vi.fn().mockRejectedValue(new Error("Unexpected network call"));
    vi.stubGlobal("fetch", fetch);
    expect(reloadDemoTablesFromStorage()).toBe(true);
    expect(readDemoBadges(ownerA)).not.toContain("task_warrior");
    const { error } = await demoSupabase.from("tasks").update({ completed: true }).eq("id", `${ownerA}-task-24`);
    expect(error).toBeNull();
    const saved = localStorage.getItem(DEMO_TABLES_STORAGE_KEY)!;
    expect(readDemoBadges(ownerA)).toContain("task_warrior");
    resetDemoTablesToSeed();
    expect(reloadDemoTablesFromStorage()).toBe(true);
    expect(readDemoBadges(ownerA)).toContain("task_warrior");
    expect(readDemoBadges(ownerB)).not.toContain("task_warrior");
    expect(localStorage.getItem(DEMO_TABLES_STORAGE_KEY)).toBe(saved);
    expect(JSON.parse(saved).research_achievements).toEqual([
      { user_id: ownerA, achievement_type: "task_warrior", xp_awarded: 500 },
    ]);
    expect(JSON.parse(saved).xp_activities).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("ignores malformed optional activity tables from a saved demo", () => {
    localStorage.setItem(DEMO_TABLES_STORAGE_KEY, JSON.stringify({ notes: [], papers: {}, tasks: [null], daily_logs: 1 }));
    expect(reloadDemoTablesFromStorage()).toBe(true);
    expect(readDemoBadges(ownerA)).toEqual([]);
  });
});
