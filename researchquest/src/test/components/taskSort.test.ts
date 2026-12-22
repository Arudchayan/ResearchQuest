import { describe, expect, it } from "vitest";
import { compareTasks } from "../../components/tasks/taskSort";
import type { SortOption } from "../../components/tasks/taskTypes";
import type { Task } from "../../types/database";

function task(overrides: Partial<Task>): Task {
  return {
    id: "a",
    user_id: "u",
    title: "T",
    priority: "medium",
    completed: false,
    due_date: "2026-05-01",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...overrides,
  } as Task;
}

const options: SortOption[] = ["due_date", "priority", "recent"];

describe("compareTasks", () => {
  it.each(options)("compares a row with itself as zero for %s", (option) => {
    const row = task({ id: "x" });
    expect(compareTasks(row, row, option)).toBe(0);
    expect(compareTasks(task({ id: "x" }), task({ id: "x" }), option)).toBe(0);
  });

  it.each(options)("orders rows with identical keys by id in both directions for %s", (option) => {
    const first = task({ id: "a" });
    const second = task({ id: "b" });
    expect(compareTasks(first, second, option)).toBe(-1);
    expect(compareTasks(second, first, option)).toBe(1);
  });

  it.each(options)("gives the same order on repeated sorts for %s", (option) => {
    const rows = ["d", "b", "a", "c"].map((id) => task({ id }));
    const once = [...rows].sort((x, y) => compareTasks(x, y, option)).map((row) => row.id);
    const again = [...rows].reverse().sort((x, y) => compareTasks(x, y, option)).map((row) => row.id);
    expect(once).toEqual(["a", "b", "c", "d"]);
    expect(again).toEqual(once);
  });

  it("keeps the documented primary keys ahead of the id tie-breaker", () => {
    const early = task({ id: "z", due_date: "2026-01-01" });
    const late = task({ id: "a", due_date: "2026-02-01" });
    expect(compareTasks(early, late, "due_date")).toBe(-1);
    const older = task({ id: "a", created_at: "2026-01-01T00:00:00Z" });
    const newer = task({ id: "b", created_at: "2026-02-01T00:00:00Z" });
    expect(compareTasks(older, newer, "recent")).toBe(1);
    expect(compareTasks(task({ id: "a", priority: "low" }), task({ id: "b", priority: "high" }), "priority")).toBe(2);
  });
});
