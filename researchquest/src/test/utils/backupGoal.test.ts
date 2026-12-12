import { expect, it } from "vitest";
import { toOwnedBackupGoal, validBackupGoals } from "../../utils/backupGoal";
import type { ResearchGoal } from "../../types/database";

const goal: ResearchGoal = {
  id: "8269ac33-87c9-4b0a-8e5d-4b4110f3384e", user_id: "source",
  title: "Review papers", description: null, target_date: "2027-01-01",
  target_value: 20, progress: 4, progress_source: "manual", status: "active",
  created_at: "2026-12-12T00:00:00Z", updated_at: "2026-12-12T00:00:00Z",
};

it("accepts legacy and both current goal sources, then assigns the destination owner", () => {
  expect(validBackupGoals(undefined)).toBe(true);
  expect(validBackupGoals([goal])).toBe(true);
  const linked = { ...goal, progress_source: "papers_added" as const, status: "archived" as const };
  expect(validBackupGoals([linked])).toBe(true);
  expect(toOwnedBackupGoal({ ...linked, note: "discard" } as ResearchGoal, "destination"))
    .toEqual({ ...linked, user_id: "destination" });
});

it("rejects malformed goals or equivalent ID spellings before writes", () => {
  for (const patch of [
    { title: "" }, { progress: null }, { status: "deleted" }, { target_value: 0 },
    { id: "invalid" }, { target_date: "2027-02-31" }, { progress_source: "" },
  ]) expect(validBackupGoals([{ ...goal, ...patch }])).toBe(false);
  expect(validBackupGoals([goal, { ...goal, id: goal.id.toUpperCase() }])).toBe(false);
});
