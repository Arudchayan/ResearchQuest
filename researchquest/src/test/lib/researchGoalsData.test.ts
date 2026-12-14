import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { demoSessionUser, demoSupabase, resetDemoTablesToSeed } from "../../lib/demoSupabase";
import {
  readResearchGoals, removeResearchGoal, restoreResearchGoal,
  saveResearchGoal, setResearchGoalStatus,
} from "../../lib/researchGoalsData";

vi.mock("../../lib/supabase", () => ({ get supabase() { return demoSupabase; } }));

const owner = demoSessionUser.id;
const draft = {
  title: "Read more", description: "", targetDate: "2027-03-01", targetValue: 10,
  progress: 2, source: "manual" as const,
};

beforeEach(resetDemoTablesToSeed);
afterEach(() => {
  localStorage.removeItem("rq_demo_tables_v1");
  resetDemoTablesToSeed();
});

describe("Research Goals data in the demo adapter", () => {
  it("shows the seeded goal and keeps account reads isolated", async () => {
    expect(await readResearchGoals(owner)).toMatchObject([{ id: "8269ac33-87c9-4b0a-8e5d-4b4110f3384e", progress: 4 }]);
    expect(await readResearchGoals("synthetic-other")).toEqual([]);
  });

  it("creates, edits, completes, archives, deletes and restores the same goal", async () => {
    const created = await saveResearchGoal(owner, draft);
    expect(created).toMatchObject({ title: "Read more", user_id: owner, status: "active" });
    const edited = await saveResearchGoal(owner, { ...draft, title: "Read next", progress: 3 }, created.id);
    expect(edited).toMatchObject({ title: "Read next", progress: 3 });
    expect(await setResearchGoalStatus(owner, created.id, "completed")).toMatchObject({ status: "completed" });
    expect(await setResearchGoalStatus(owner, created.id, "archived")).toMatchObject({ status: "archived" });
    const removed = await removeResearchGoal(owner, created.id);
    expect((await readResearchGoals(owner)).some((goal) => goal.id === created.id)).toBe(false);
    const restored = await restoreResearchGoal(owner, removed);
    expect(restored).toMatchObject({ id: created.id, progress: 3, status: "archived" });
    expect((await readResearchGoals(owner)).filter((goal) => goal.id === created.id)).toHaveLength(1);
  });

  it("rejects missing owners, invalid drafts and cross-account changes", async () => {
    const goal = (await readResearchGoals(owner))[0];
    await expect(saveResearchGoal("", draft)).rejects.toThrow("Sign in");
    await expect(saveResearchGoal(owner, { ...draft, title: " " })).rejects.toThrow("title");
    await expect(saveResearchGoal("synthetic-other", draft, goal.id)).rejects.toThrow("Could not save");
    await expect(removeResearchGoal("synthetic-other", goal.id)).rejects.toThrow("Could not delete");
    await expect(restoreResearchGoal("synthetic-other", goal)).rejects.toThrow("another account");
    expect(await readResearchGoals(owner)).toEqual([goal]);
  });

  it("restores once even on concurrent retries and never overwrites a newer edit", async () => {
    const original = (await readResearchGoals(owner))[0];
    const snapshot = await removeResearchGoal(owner, original.id);
    await Promise.all([restoreResearchGoal(owner, snapshot), restoreResearchGoal(owner, snapshot)]);
    expect((await readResearchGoals(owner)).filter((goal) => goal.id === original.id)).toHaveLength(1);
    await saveResearchGoal(owner, { ...draft, title: "Newer title", progress: 9 }, original.id);
    expect(await restoreResearchGoal(owner, snapshot)).toMatchObject({ title: "Newer title", progress: 9 });
    const matches = (await readResearchGoals(owner)).filter((goal) => goal.id === original.id);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({ title: "Newer title", progress: 9 });
  });

  it("loads beyond the first 500 rows", async () => {
    await demoSupabase.from("research_goals").insert(
      Array.from({ length: 501 }, (_, i) => ({
        id: `goal-fixture-${i}`, user_id: owner, title: `Goal ${i}`, status: "active",
      })),
    );
    expect(await readResearchGoals(owner)).toHaveLength(502);
  });
});
