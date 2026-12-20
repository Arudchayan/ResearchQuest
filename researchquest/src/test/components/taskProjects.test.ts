import { describe, expect, it } from "vitest";
import { projectLabel, projectLabels } from "../../components/tasks/taskProjects";

describe("task project labels", () => {
  it("uses names and adds an id suffix only when names collide", () => {
    const labels = projectLabels([
      { id: "aaaaaaaa-0000-4000-8000-000000000001", name: "Thesis" },
      { id: "bbbbbbbb-0000-4000-8000-000000000002", name: "thesis " },
      { id: "cccccccc-0000-4000-8000-000000000003", name: "Survey" },
    ]);
    expect(labels.get("aaaaaaaa-0000-4000-8000-000000000001")).toBe("Thesis (aaaaaaaa)");
    expect(labels.get("bbbbbbbb-0000-4000-8000-000000000002")).toBe("thesis (bbbbbbbb)");
    expect(labels.get("cccccccc-0000-4000-8000-000000000003")).toBe("Survey");
  });

  it("labels an unresolved id as unknown", () => {
    expect(projectLabel(new Map(), "dddddddd-0000-4000-8000-000000000004")).toBe("Unknown project (dddddddd)");
  });
});
