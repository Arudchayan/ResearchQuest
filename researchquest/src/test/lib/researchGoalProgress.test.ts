import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { demoSupabase, resetDemoTablesToSeed } from "../../lib/demoSupabase";
import { readLinkedGoalProgress } from "../../lib/researchGoalProgress";

vi.mock("../../lib/supabase", () => ({ get supabase() { return demoSupabase; } }));

const owner = "synthetic-goal-progress-owner";
const first = "2026-12-10T10:00:00Z";
const end = new Date("2026-12-12T12:00:00Z");
beforeEach(resetDemoTablesToSeed);
afterEach(resetDemoTablesToSeed);

it("counts more than a screen page, only for this owner and since creation", async () => {
  for (const [table, count] of [["papers", 101], ["notes", 104]] as const) {
    await demoSupabase.from(table).insert([
      ...Array.from({ length: count }, (_, i) => ({
        id: `${table}-goal-${i}`, user_id: owner, created_at: first,
      })),
      { id: `${table}-other`, user_id: "other", created_at: first },
      { id: `${table}-early`, user_id: owner, created_at: "2026-12-10T09:59:59Z" },
      { id: `${table}-end`, user_id: owner, created_at: end.toISOString() },
    ]);
  }
  await expect(readLinkedGoalProgress(owner, "papers_added", first, end)).resolves.toBe(101);
  await expect(readLinkedGoalProgress(owner, "notes_created", first, end)).resolves.toBe(104);
  await expect(readLinkedGoalProgress("no-rows", "notes_created", first, end)).resolves.toBe(0);
});

it("keeps focus minutes across midnight and reads the final page", async () => {
  await demoSupabase.from("focus_sessions").insert([
    ...Array.from({ length: 500 }, (_, i) => ({
      id: `goal-focus-${String(i).padStart(4, "0")}`, user_id: owner,
      completed_at: "2026-12-10T23:59:59Z", duration_seconds: 3,
    })),
    { id: "goal-focus-0500", user_id: owner, completed_at: "2026-12-11T00:00:01Z", duration_seconds: 1080 },
    { id: "goal-focus-0501", user_id: "other", completed_at: first, duration_seconds: 600 },
    { id: "goal-focus-0502", user_id: owner, completed_at: "2026-12-09T11:00:00Z", duration_seconds: 600 },
  ]);
  await expect(readLinkedGoalProgress(owner, "focus_minutes", first, end)).resolves.toBe(43);
});

it("does not convert an unavailable date or canceled read to zero", async () => {
  await expect(readLinkedGoalProgress(owner, "papers_added", "", end)).rejects.toThrow("unavailable");
  const controller = new AbortController();
  controller.abort();
  await expect(readLinkedGoalProgress(owner, "notes_created", first, end, controller.signal)).rejects.toThrow();
});
