import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TaskFormFields } from "../../components/tasks/TaskFormFields";
import { TaskToolbar } from "../../components/tasks/TaskToolbar";
import { EMPTY_TASK_FORM } from "../../components/tasks/taskForm";
import { DEFAULT_TASK_FILTERS, matchesTaskFilters } from "../../components/tasks/taskFilters";
import { projectLabel, projectLabels, projectOptionLabels } from "../../components/tasks/taskProjects";
import type { Task } from "../../types/database";

const A = "aaaaaaaa-0000-4000-8000-000000000001";
const B = "bbbbbbbb-0000-4000-8000-000000000002";
const C = "cccccccc-0000-4000-8000-000000000003";
const unknown = "dddddddd-0000-4000-8000-000000000004";
const projects = [{ id: A, name: "Thesis" }, { id: B, name: " Thesis " }, { id: C, name: "Grant" }];
const names = projectLabels(projects);
const texts = (select: HTMLElement) => within(select).getAllByRole("option").map(option => [option.textContent, (option as HTMLOptionElement).value]);

describe("task project select labels", () => {
  it("disambiguates known duplicates without changing the original name map", () => {
    const labels = projectOptionLabels(names);
    expect([...labels]).toEqual([[A, "Thesis · aaaaaaaa"], [B, "Thesis · bbbbbbbb"], [C, "Grant"]]);
    expect(projectLabel(names, A)).toBe("Thesis");
    expect(projectLabel(labels, unknown)).toBe("Unknown project (dddddddd)");
    expect([...projectOptionLabels(new Map([...names].reverse()))].sort()).toEqual([...labels].sort());
  });

  it("handles collapsed whitespace, shared ID prefixes, sentinel names and name-like suffixes", () => {
    const samePrefix = "aaaaaaaa-0000-4000-8000-000000000005";
    const rows = projectLabels([
      { id: A, name: "Lab   notes" },
      { id: samePrefix, name: "Lab notes" },
      { id: B, name: "No project" },
      { id: C, name: "No project · bbbbbbbb" },
    ]);
    const labels = projectOptionLabels(rows);
    expect(labels.get(A)).toContain(A);
    expect(labels.get(samePrefix)).toContain(samePrefix);
    expect(labels.get(B)).toBe(`No project · ${B}`);
    expect(labels.get(C)).toBe("No project · bbbbbbbb");
    expect(new Set([...labels.values()].map(s => s.replace(/\s+/g, " "))).size).toBe(4);
  });

  it("keeps option IDs and identical labels in the editor and a filtered toolbar subset", () => {
    const formChange = vi.fn();
    const filterChange = vi.fn();
    render(<>
      <TaskFormFields values={{ ...EMPTY_TASK_FORM, projectId: A }} onChange={formChange} fieldErrors={{}} onClearError={vi.fn()} projects={projects} projectNames={names} autoFocusTitle={false} />
      <TaskToolbar filters={{ ...DEFAULT_TASK_FILTERS, project: B }} onChange={filterChange} projectIds={[A]} projectNames={names} courseCounts={[]} sort="due_date" onSortChange={vi.fn()} groupBy="none" onGroupByChange={vi.fn()} compact={false} onCompactChange={vi.fn()} />
    </>);
    const editor = screen.getByLabelText("Project (Optional)");
    const toolbar = screen.getByLabelText("Filter by project");
    expect(editor).toHaveValue(A);
    expect(toolbar).toHaveValue(B);
    expect(texts(editor)).toEqual([["No project", ""], ["Thesis · aaaaaaaa", A], ["Thesis · bbbbbbbb", B], ["Grant", C]]);
    expect(texts(toolbar)).toEqual([["All projects", "all"], ["Thesis · aaaaaaaa", A], ["Thesis · bbbbbbbb", B]]);
    fireEvent.change(editor, { target: { value: B } });
    fireEvent.change(toolbar, { target: { value: A } });
    expect(formChange).toHaveBeenCalledWith({ projectId: B });
    expect(filterChange).toHaveBeenCalledWith({ project: A });
    expect(matchesTaskFilters({ project_id: A } as Task, { ...DEFAULT_TASK_FILTERS, project: B })).toBe(false);
    expect(matchesTaskFilters({ project_id: B } as Task, { ...DEFAULT_TASK_FILTERS, project: B })).toBe(true);
  });

  it("retains an unresolved stored project and original empty/all options", () => {
    render(<>
      <TaskFormFields values={{ ...EMPTY_TASK_FORM, projectId: unknown }} onChange={vi.fn()} fieldErrors={{}} onClearError={vi.fn()} projects={projects} projectNames={names} autoFocusTitle={false} />
      <TaskToolbar filters={{ ...DEFAULT_TASK_FILTERS, project: unknown }} onChange={vi.fn()} projectIds={[]} projectNames={names} courseCounts={[]} sort="due_date" onSortChange={vi.fn()} groupBy="none" onGroupByChange={vi.fn()} compact={false} onCompactChange={vi.fn()} />
    </>);
    const editor = screen.getByLabelText("Project (Optional)");
    const toolbar = screen.getByLabelText("Filter by project");
    expect(editor).toHaveValue(unknown);
    expect(toolbar).toHaveValue(unknown);
    expect(texts(editor)).toContainEqual(["Unknown project (dddddddd)", unknown]);
    expect(texts(toolbar)).toEqual([["All projects", "all"], ["Unknown project (dddddddd)", unknown]]);
  });
});
