import { describe, expect, it } from "vitest";
import type { Task } from "../../types/database";
import { convertTasksToCSV, convertTasksToJSON, convertTasksToMarkdown } from "../../utils/export";
import { taskSubtasks, validTaskSubtasks } from "../../utils/taskSubtasks";

const item = { id: "step-1", title: "Read methods", done: true };

describe("task checklist limits and exports", () => {
  it("handles legacy tasks and accepts 50 distinct entries", () => {
    expect(taskSubtasks({} as Task)).toEqual([]);
    expect(validTaskSubtasks(Array.from({ length: 50 }, (_, i) => ({ ...item, id: String(i) })))).toBe(true);
  });

  it("rejects too many items, blank/long titles, and repeated identifiers", () => {
    expect(validTaskSubtasks(Array.from({ length: 51 }, (_, i) => ({ ...item, id: String(i) })))).toBe(false);
    expect(validTaskSubtasks([{ ...item, title: "x".repeat(201) }])).toBe(false);
    expect(validTaskSubtasks([{ ...item, title: " " }])).toBe(false);
    expect(validTaskSubtasks([item, item])).toBe(false);
    expect(validTaskSubtasks([{ ...item, done: "yes" }])).toBe(false);
  });

  it("exports the original ordered checklist in JSON and renders checked items in text", () => {
    const task = { id: "one", title: "Research", priority: "medium", subtasks: [item] } as Task;
    expect(JSON.parse(convertTasksToJSON([task]))[0].subtasks).toEqual([item]);
    expect(convertTasksToCSV([task])).toContain("Read methods");
    expect(convertTasksToMarkdown([task])).toContain("- [x] Read methods");
  });
});
