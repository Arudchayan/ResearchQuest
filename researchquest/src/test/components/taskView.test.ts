import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_TASK_VIEW, loadTaskView, saveTaskView } from "../../components/tasks/taskView";
import { DEFAULT_TASK_FILTERS, hasActiveTaskFilters, matchesTaskFilters } from "../../components/tasks/taskFilters";
import { listSections } from "../../components/tasks/taskGroups";
import type { Task } from "../../types/database";

const task = (id: string, patch: Partial<Task> = {}): Task => ({
  id, user_id: "u", title: id, completed: false, priority: "medium",
  created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z", ...patch,
});

beforeEach(() => localStorage.clear());

describe("remembered task view", () => {
  const view = {
    ...DEFAULT_TASK_VIEW, sort: "priority" as const, compact: true,
    filters: { ...DEFAULT_TASK_FILTERS, category: "Reading" as const, query: "secret" },
  };

  it("restores one account's choices, without the search text, and forgets them on reset", () => {
    saveTaskView("one", view);
    expect(loadTaskView("one")).toEqual({ ...view, filters: { ...view.filters, query: "" } });
    expect(localStorage.getItem("rq_task_view_one")).not.toContain("secret");
    expect(loadTaskView("two")).toEqual(DEFAULT_TASK_VIEW);
    saveTaskView("one", null);
    expect(loadTaskView("one")).toEqual(DEFAULT_TASK_VIEW);
  });

  it("replaces stored values it does not recognise with defaults", () => {
    localStorage.setItem("rq_task_view_one", JSON.stringify({
      sort: "random", groupBy: 3, compact: "yes",
      filters: { status: "gone", category: "Nope", project: 7, priorities: "high", due: "soon", dueFrom: "tomorrow" },
    }));
    expect(loadTaskView("one")).toEqual(DEFAULT_TASK_VIEW);
    localStorage.setItem("rq_task_view_one", "{not json");
    expect(loadTaskView("one")).toEqual(DEFAULT_TASK_VIEW);
  });
});

describe("due date filter", () => {
  const rows = [task("undated"), task("first", { due_date: "2027-01-01" }), task("last", { due_date: "2027-01-31T00:00:00+00:00" }), task("after", { due_date: "2027-02-01" })];
  const match = (patch: Partial<typeof DEFAULT_TASK_FILTERS>) =>
    rows.filter((row) => matchesTaskFilters(row, { ...DEFAULT_TASK_FILTERS, ...patch })).map((row) => row.id);

  it("keeps both ends of a range, an open side, and undated work apart", () => {
    expect(match({ due: "range", dueFrom: "2027-01-01", dueTo: "2027-01-31" })).toEqual(["first", "last"]);
    expect(match({ due: "range", dueFrom: "2027-01-31" })).toEqual(["last", "after"]);
    expect(match({ due: "none" })).toEqual(["undated"]);
    expect(match({ due: "none", category: "Reading" })).toEqual([]);
  });

  it("counts a range as a filter only once it has a bound", () => {
    expect(match({ due: "range" })).toHaveLength(4);
    expect(hasActiveTaskFilters({ ...DEFAULT_TASK_FILTERS, due: "range" })).toBe(false);
    expect(hasActiveTaskFilters({ ...DEFAULT_TASK_FILTERS, due: "none" })).toBe(true);
  });
});

describe("listSections", () => {
  it("stops at the limit across groups while keeping each group's full count", () => {
    const rows = [task("a", { category: "Research" }), task("b", { category: "Research" }), task("c", { category: "Reading" }), task("d", { category: "Reading" }), task("e")];
    const { sections, listed } = listSections(rows, "category", 3);
    expect(listed.map((row) => row.id)).toEqual(["a", "b", "c"]);
    expect(sections.map(({ label, count, tasks }) => [label, count, tasks.length])).toEqual([["Research", 2, 2], ["Reading", 2, 1]]);
    expect(listSections(rows, "none", 100).listed).toHaveLength(5);
  });
});
