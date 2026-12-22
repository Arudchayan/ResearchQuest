import { describe, expect, it } from "vitest";
import { projectLabel, projectLabels } from "../../components/tasks/taskProjects";

describe("task project labels", () => {
  it("maps ids to trimmed names and keeps similarly named projects distinct", () => {
    const labels = projectLabels([
      { id: "aaaaaaaa-0000-4000-8000-000000000001", name: "Thesis " },
      { id: "bbbbbbbb-0000-4000-8000-000000000002", name: "Thesis two" },
    ]);
    expect(projectLabel(labels, "aaaaaaaa-0000-4000-8000-000000000001")).toBe("Thesis");
    expect(projectLabel(labels, "bbbbbbbb-0000-4000-8000-000000000002")).toBe("Thesis two");
  });

  it("labels an unresolved id as unknown", () => {
    expect(projectLabel(new Map(), "dddddddd-0000-4000-8000-000000000004")).toBe("Unknown project (dddddddd)");
  });
});
