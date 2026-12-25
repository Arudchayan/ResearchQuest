import { describe, expect, it } from "vitest";
import type { Task } from "../../types/database";
import { reviewCandidates } from "../../components/dashboard/todayReviewCandidates";

function task(id: string, overrides: Partial<Task> = {}): Task {
  return { id, title: id, user_id: "a", priority: "medium", completed: false,
    created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z", ...overrides };
}
describe("Today review candidates", () => {
  const day = "2026-12-25";
  it("filters already planned, due-today, completed and other-account rows", () => {
    const input = [task("earlier", { due_date: "2026-12-24" }), task("upcoming", { due_date: "2026-12-26" }),
      task("undated"), task("due", { due_date: "2026-12-25T00:00:00Z" }), task("planned"),
      task("finished", { completed: true }), task("foreign", { user_id: "b" })];
    const prior = JSON.stringify(input);
    expect(reviewCandidates(input, "a", day, new Set(["planned"])).map(({ task, reason }) => [task.id, reason]))
      .toEqual([["earlier", "Overdue"], ["upcoming", "Upcoming"], ["undated", "No due date"]]);
    expect(JSON.stringify(input)).toBe(prior);
  });
  it("orders by due day and priority, deduplicates, and treats invalid dates honestly", () => {
    const input = [task("late", { due_date: "2026-12-31" }), task("low", { due_date: "2026-12-27", priority: "low" }),
      task("high", { due_date: "2026-12-27", priority: "high" }), task("high", { due_date: "2026-12-27", priority: "high" }),
      task("invalid", { due_date: "2026-02-31" })];
    expect(reviewCandidates(input, "a", day, new Set()).map(({ task }) => task.id)).toEqual(["high", "low", "late", "invalid"]);
    expect(reviewCandidates(input, "", day, new Set())).toEqual([]);
  });
});
