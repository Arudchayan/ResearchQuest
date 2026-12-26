import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ResearchProjects from "../../components/projects/ResearchProjects";

const { projects, milestones, canRename, rename, lib, toastSuccess, mode } = vi.hoisted(() => ({
  projects: vi.fn(), milestones: vi.fn(), canRename: vi.fn(), rename: vi.fn(), toastSuccess: vi.fn(),
  mode: { demo: false },
  lib: {
    setDemoProjectBrief: vi.fn(),
    createResearchProject: vi.fn(), deleteResearchProject: vi.fn(), restoreResearchProject: vi.fn(),
    createProjectMilestone: vi.fn(), setMilestoneCompleted: vi.fn(), setDemoProjectDates: vi.fn(),
    deleteProjectMilestone: vi.fn(), restoreProjectMilestone: vi.fn(),
  },
}));
vi.mock("../../lib/researchProjects", () => ({
  readResearchProjects: projects, readProjectMilestones: milestones,
  canEditResearchProjects: canRename, renameResearchProject: rename, ...lib,
  PROJECT_BRIEF_LIMIT: 1000,
  projectStatusLabels: { active: "Active", completed: "Completed", archived: "Archived" },
  isProjectStatus: (value: unknown) => value === "active" || value === "completed" || value === "archived",
}));
vi.mock("../../lib/supabase", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../lib/supabase")>(),
  get isDemoMode() { return mode.demo; },
}));
vi.mock("sonner", () => ({ toast: { success: toastSuccess, dismiss: vi.fn() } }));

const project = (id: string, name: string) => ({
  id, name, user_id: "owner", status: "active", start_date: null, target_date: null,
});
function openProjects() {
  const summary = screen.getByText("Projects");
  const details = summary.closest("details")!;
  details.open = true;
  fireEvent(details, new Event("toggle"));
}

beforeEach(() => {
  mode.demo = false;
  canRename.mockReset().mockReturnValue(false);
  rename.mockReset();
  projects.mockReset();
  milestones.mockReset();
  toastSuccess.mockReset();
  Object.values(lib).forEach((fn) => fn.mockReset());
});

describe("Research Projects first slice", () => {
  it("loads only when opened, then reads progress for the chosen project", async () => {
    projects.mockResolvedValue({ rows: [project("one", "Thesis")], more: false });
    milestones.mockResolvedValue({
      rows: [{ id: "a", title: "Draft", completed: true }, { id: "b", title: "Review", completed: false }],
      more: false,
    });
    render(<ResearchProjects owner="owner" />);
    expect(projects).not.toHaveBeenCalled();
    openProjects();
    const select = await screen.findByRole("combobox", { name: "Research project" });
    expect(projects).toHaveBeenCalledWith("owner");
    expect(milestones).not.toHaveBeenCalled();
    fireEvent.change(select, { target: { value: "one" } });
    expect(await screen.findByText("1 of 2 milestones complete")).toBeVisible();
    expect(milestones).toHaveBeenCalledWith("owner", "one");
    expect(screen.getByText("Active")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Rename project" })).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });

  it("does not show stale data after a project or account switch", async () => {
    let finishOld!: (value: unknown) => void;
    projects.mockImplementation(async (id) => ({
      rows: id === "other" ? [project("other", "Other workspace")] : [project("one", "Thesis"), project("two", "Paper")],
      more: false,
    }));
    milestones.mockImplementation((_, id) => id === "one"
      ? new Promise((resolve) => { finishOld = resolve; })
      : Promise.resolve({ rows: [{ id: "b", title: "New panel", completed: false }], more: false }));
    const { rerender } = render(<ResearchProjects owner="owner" />);
    openProjects();
    const select = await screen.findByRole("combobox");
    fireEvent.change(select, { target: { value: "one" } });
    await waitFor(() => expect(milestones).toHaveBeenCalledWith("owner", "one"));
    fireEvent.change(select, { target: { value: "two" } });
    expect(await screen.findByText("New panel")).toBeVisible();
    finishOld({ rows: [{ id: "old", title: "Old panel", completed: true }], more: false });
    expect(screen.queryByText("Old panel")).not.toBeInTheDocument();
    rerender(<ResearchProjects owner="other" />);
    expect(await screen.findByRole("option", { name: "Other workspace" })).toBeVisible();
    expect(screen.queryByText("New panel")).not.toBeInTheDocument();
  });

  it("reports a read failure and never passes capped milestone progress off as the total", async () => {
    projects.mockRejectedValueOnce(new Error("unavailable"))
      .mockResolvedValueOnce({ rows: [project("one", "Thesis")], more: false });
    milestones.mockResolvedValue({ rows: [{ id: "milestone", title: "Write", completed: true }], more: true });
    render(<ResearchProjects owner="owner" />);
    openProjects();
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load projects");
    expect(screen.queryByText("No research projects yet.")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry projects" }));
    fireEvent.change(await screen.findByRole("combobox"), { target: { value: "one" } });
    expect(await screen.findByText("1 of the first 1 milestones complete")).toBeVisible();
  });
});

describe("Project picker labels", () => {
  async function openPicker(demo: boolean) {
    mode.demo = demo;
    projects.mockResolvedValue({ rows: [
      project("one", "Thesis"), { ...project("two", "Thesis"), status: "archived" },
      project("three", "Grant"), project("four", "Thesis (Active, 1)"),
      project("five", "Thesis (Active, 1) (2)"),
    ], more: false });
    milestones.mockResolvedValue({ rows: [], more: false });
    render(<ResearchProjects owner="owner" />);
    openProjects();
    return screen.findByRole("combobox", { name: "Research project" });
  }

  it.each([false, true])("distinguishes same-name projects without altering selected IDs (demo=%s)", async (demo) => {
    const picker = await openPicker(demo);
    expect(screen.getByRole("option", { name: "Thesis (Active, 1) (3)", exact: true })).toHaveValue("one");
    expect(screen.getByRole("option", { name: "Thesis (Active, 1)", exact: true })).toHaveValue("four");
    expect(screen.getByRole("option", { name: "Thesis (Active, 1) (2)", exact: true })).toHaveValue("five");
    expect(screen.getByRole("option", { name: "Thesis (Archived, 2)" })).toHaveValue("two");
    expect(screen.getByRole("option", { name: "Grant" })).toHaveValue("three");
    fireEvent.change(picker, { target: { value: "two" } });
    expect(await screen.findByRole("heading", { name: "Thesis", exact: true })).toBeVisible();
    await waitFor(() => expect(milestones).toHaveBeenCalledWith("owner", "two"));
  });

  it("keeps the distinct label and selected ID outside the demo status filter", async () => {
    const picker = await openPicker(true);
    fireEvent.change(picker, { target: { value: "two" } });
    expect(await screen.findByRole("heading", { name: "Thesis", exact: true })).toBeVisible();
    await waitFor(() => expect(milestones).toHaveBeenCalledWith("owner", "two"));
    fireEvent.change(screen.getByRole("combobox", { name: "Filter projects by status" }), { target: { value: "active" } });
    expect(screen.getByRole("option", { name: "Thesis (Archived, 2)" })).toBeInTheDocument();
    expect(picker).toHaveValue("two");
  });
});

describe("Project rename", () => {
  it("keeps the draft on failure, skips a no-op and refreshes after one successful retry", async () => {
    canRename.mockReturnValue(true);
    let finishRefresh!: (result: { rows: ReturnType<typeof project>[]; more: boolean }) => void;
    projects.mockResolvedValueOnce({ rows: [project("one", "Thesis")], more: false })
      .mockImplementationOnce(() => new Promise((resolve) => { finishRefresh = resolve; }));
    milestones.mockResolvedValue({ rows: [], more: false });
    rename.mockRejectedValueOnce(new Error("Try again.")).mockResolvedValueOnce(undefined);
    render(<ResearchProjects owner="owner" />);
    openProjects();
    fireEvent.change(await screen.findByRole("combobox"), { target: { value: "one" } });
    fireEvent.click(screen.getByRole("button", { name: "Rename project" }));
    const field = screen.getByRole("textbox", { name: "Project name" });
    expect(field).toHaveFocus();
    expect(screen.getByRole("button", { name: "Save name" })).toBeDisabled();
    fireEvent.change(field, { target: { value: "Revised thesis" } });
    fireEvent.click(screen.getByRole("button", { name: "Save name" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Try again.");
    expect(field).toHaveValue("Revised thesis");
    expect(screen.getByRole("heading", { name: "Thesis" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Save name" }));
    await waitFor(() => expect(projects).toHaveBeenCalledTimes(2));
    expect(screen.getByText("Loading projects…")).toBeVisible();
    expect(screen.queryByRole("combobox", { name: "Research project" })).not.toBeInTheDocument();
    finishRefresh({ rows: [project("one", "Revised thesis")], more: false });
    expect(await screen.findByRole("heading", { name: "Revised thesis" })).toBeVisible();
    await waitFor(() => {
      const picker = screen.getByRole("combobox", { name: "Research project" });
      expect(picker).toHaveValue("one");
      expect(picker).toHaveFocus();
    });
    expect(rename).toHaveBeenCalledTimes(2);
    expect(rename).toHaveBeenLastCalledWith("owner", project("one", "Thesis"), "Revised thesis");
  });
  it("renames a demo project without clearing its open drafts or losing focus", async () => {
    mode.demo = true;
    canRename.mockReturnValue(true);
    projects.mockResolvedValueOnce({ rows: [project("one", "Thesis"), project("two", "Zebra"), project("three", "Équipe")], more: false })
      .mockResolvedValue({ rows: [project("two", "Zebra"), project("one", "apple"), project("three", "Équipe")], more: false });
    milestones.mockResolvedValue({ rows: [], more: false });
    rename.mockResolvedValue(undefined);
    render(<ResearchProjects owner="owner" />);
    openProjects();
    const picker = await screen.findByRole("combobox", { name: "Research project" });
    fireEvent.change(picker, { target: { value: "one" } });
    const brief = screen.getByRole("textbox", { name: "Project brief (optional)" });
    const milestone = await screen.findByRole("textbox", { name: "New milestone" });
    fireEvent.change(brief, { target: { value: "Draft context" } });
    fireEvent.change(milestone, { target: { value: "Draft checkpoint" } });
    fireEvent.click(screen.getByRole("button", { name: "Rename project" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Project name" }), { target: { value: "  apple  " } });
    fireEvent.click(screen.getByRole("button", { name: "Save name" }));
    expect(await screen.findByRole("heading", { name: "apple" })).toBeVisible();
    expect(screen.getByRole("textbox", { name: "Project brief (optional)" })).toHaveValue("Draft context");
    expect(await screen.findByRole("textbox", { name: "New milestone" })).toHaveValue("Draft checkpoint");
    await waitFor(() => expect(screen.getByRole("button", { name: "Rename project" })).toHaveFocus());
    expect(picker).toHaveValue("one");
    expect(Array.from((picker as HTMLSelectElement).options, (item) => item.text)).toEqual([
      "Choose a project", "Zebra", "apple", "Équipe",
    ]);
    expect(projects).toHaveBeenCalledTimes(1);
    expect(milestones).toHaveBeenCalledTimes(1);
  });

});

type Toast = { action: { label: string; onClick: (event: { preventDefault: () => void }) => Promise<void> } };
const toastClick = () => ({ preventDefault: vi.fn() });
const undoLast = async (label = "Undo") => {
  const options = toastSuccess.mock.lastCall?.[1] as Toast;
  expect(options.action.label).toBe(label);
  await act(() => options.action.onClick(toastClick()));
};
const milestone = (id: string, title: string, completed: boolean, created_at: string) => ({
  id, title, completed, created_at, user_id: "owner", project_id: "one",
});

describe("Project and milestone editing", () => {
  beforeEach(() => canRename.mockReturnValue(true));

  it.each(["saved", "failed", "no new focus", "left then blurred"] as const)(
    "restores date-form focus only when appropriate after a delayed save (%s)",
    async (result) => {
      mode.demo = true;
      projects.mockResolvedValue({ rows: [project("one", "Thesis")], more: false });
      milestones.mockResolvedValue({ rows: [], more: false });
      let resolveSave!: () => void;
      let rejectSave!: (error: Error) => void;
      lib.setDemoProjectDates.mockReturnValue(new Promise<void>((resolve, reject) => {
        resolveSave = resolve;
        rejectSave = reject;
      }));

      render(<ResearchProjects owner="owner" />);
      openProjects();
      const picker = await screen.findByRole("combobox", { name: "Research project" });
      fireEvent.change(picker, { target: { value: "one" } });
      const start = await screen.findByLabelText("Start date");
      const target = screen.getByLabelText("Target date");
      fireEvent.change(target, { target: { value: "2027-03-15" } });
      const save = screen.getByRole("button", { name: "Save dates" });
      save.focus();
      fireEvent.click(save);
      expect(lib.setDemoProjectDates).toHaveBeenCalledTimes(1);
      if (result !== "no new focus") picker.focus();
      if (result === "left then blurred") picker.blur();
      await act(async () => {
        if (result === "failed") rejectSave(new Error("Save failed"));
        else resolveSave();
      });
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const focus = result === "no new focus" ? start : result === "left then blurred" ? document.body : picker;
      expect(document.activeElement).toBe(focus);
      expect(target).toHaveValue("2027-03-15");
      const message = result === "failed" ? "Save failed" : "Project dates saved.";
      expect(screen.getByText(message)).toBeVisible();
    },
  );

  it("adds a project and selects it", async () => {
    projects.mockResolvedValueOnce({ rows: [], more: false })
      .mockResolvedValueOnce({ rows: [project("new", "Grant")], more: false });
    milestones.mockResolvedValue({ rows: [], more: false });
    lib.createResearchProject.mockResolvedValue(project("new", "Grant"));
    render(<ResearchProjects owner="owner" />);
    openProjects();
    expect(await screen.findByText("No research projects yet.")).toBeVisible();
    fireEvent.change(screen.getByRole("textbox", { name: "New project" }), { target: { value: "Grant" } });
    fireEvent.click(screen.getByRole("button", { name: "Add project" }));
    expect(await screen.findByRole("heading", { name: "Grant" })).toBeVisible();
    expect(lib.createResearchProject).toHaveBeenCalledWith("owner", "Grant");
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Research project" })).toHaveFocus());
  });

  it("toggles labelled milestone checkboxes, reverts a failed save and never sends XP", async () => {
    projects.mockResolvedValue({ rows: [project("one", "Thesis")], more: false });
    const draft = milestone("a", "Draft", false, "2026-01-01");
    milestones.mockResolvedValue({ rows: [draft, milestone("b", "Review", true, "2026-01-02")], more: false });
    lib.setMilestoneCompleted.mockResolvedValueOnce({ ...draft, completed: true })
      .mockRejectedValueOnce(new Error("Could not update the milestone. Try again."));
    render(<ResearchProjects owner="owner" />);
    openProjects();
    fireEvent.change(await screen.findByRole("combobox"), { target: { value: "one" } });
    const box = await screen.findByRole("checkbox", { name: "Draft" });
    expect(box).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Review" })).toBeChecked();
    expect(screen.getByText("1 of 2 milestones complete")).toBeVisible();
    fireEvent.click(box);
    expect(await screen.findByText("2 of 2 milestones complete")).toBeVisible();
    expect(lib.setMilestoneCompleted).toHaveBeenLastCalledWith("owner", draft, true);
    await waitFor(() => expect(box).toBeEnabled());
    fireEvent.click(box);
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not update the milestone");
    expect(box).toBeChecked();
    expect(screen.queryByText(/XP/)).not.toBeInTheDocument();
  });

  it("adds a milestone, deletes it and restores it with undo", async () => {
    projects.mockResolvedValue({ rows: [project("one", "Thesis")], more: false });
    milestones.mockResolvedValue({ rows: [], more: false });
    const added = milestone("c", "Submit", false, "2026-01-03");
    lib.createProjectMilestone.mockResolvedValue(added);
    lib.deleteProjectMilestone.mockResolvedValue(added);
    lib.restoreProjectMilestone.mockResolvedValue(undefined);
    render(<ResearchProjects owner="owner" />);
    openProjects();
    fireEvent.change(await screen.findByRole("combobox"), { target: { value: "one" } });
    const field = await screen.findByRole("textbox", { name: "New milestone" });
    fireEvent.change(field, { target: { value: "Submit" } });
    fireEvent.click(screen.getByRole("button", { name: "Add milestone" }));
    expect(await screen.findByRole("checkbox", { name: "Submit" })).toBeVisible();
    expect(lib.createProjectMilestone).toHaveBeenCalledWith("owner", "one", "Submit");
    fireEvent.click(screen.getByRole("button", { name: "Delete milestone Submit" }));
    expect(await screen.findByText("No milestones yet.")).toBeVisible();
    expect(field).toHaveFocus();
    expect(toastSuccess).toHaveBeenCalledWith("Milestone deleted", expect.anything());
    await undoLast();
    expect(await screen.findByRole("checkbox", { name: "Submit" })).toBeVisible();
    expect(lib.restoreProjectMilestone).toHaveBeenCalledWith("owner", added);
  });

  it.each(["picker", "milestone row"] as const)("settles a pending milestone deletion with focus on the %s", async (destination) => {
    const row = milestone("a", "Submit", false, "2026-01-03");
    projects.mockResolvedValue({ rows: [project("one", "Thesis")], more: false });
    milestones.mockResolvedValue({ rows: [row], more: false });
    let finish!: () => void;
    lib.deleteProjectMilestone.mockImplementation(() => new Promise<void>((resolve) => { finish = resolve; }));

    render(<ResearchProjects owner="owner" />);
    openProjects();
    const picker = await screen.findByRole("combobox", { name: "Research project" });
    fireEvent.change(picker, { target: { value: "one" } });
    const remove = await screen.findByRole("button", { name: "Delete milestone Submit" });
    remove.focus();
    fireEvent.click(remove);
    expect(lib.deleteProjectMilestone).toHaveBeenCalledWith("owner", row);
    (destination === "picker" ? picker : screen.getByRole("checkbox", { name: "Submit" })).focus();

    await act(async () => { finish(); });
    expect(screen.getByText("No milestones yet.")).toBeVisible();
    expect(destination === "picker" ? picker : screen.getByRole("textbox", { name: "New milestone" })).toHaveFocus();
    expect(toastSuccess).toHaveBeenCalledWith("Milestone deleted", expect.anything());
  });

  it("keeps milestone Undo available after a temporary restore failure", async () => {
    const row = milestone("a", "Submit", false, "2026-01-03");
    projects.mockResolvedValue({ rows: [project("one", "Thesis")], more: false });
    milestones.mockResolvedValue({ rows: [row], more: false });
    lib.deleteProjectMilestone.mockResolvedValue(row);
    lib.restoreProjectMilestone.mockRejectedValueOnce(new Error("Temporary failure"))
      .mockResolvedValueOnce(undefined);
    render(<ResearchProjects owner="owner" />);
    openProjects();
    fireEvent.change(await screen.findByRole("combobox"), { target: { value: "one" } });
    fireEvent.click(await screen.findByRole("button", { name: "Delete milestone Submit" }));
    expect(await screen.findByText("No milestones yet.")).toBeVisible();

    await undoLast();
    expect(toastSuccess).toHaveBeenLastCalledWith("Milestone was not restored", expect.anything());
    const retry = (toastSuccess.mock.lastCall?.[1] as Toast).action;
    expect(retry.label).toBe("Retry Undo");
    expect(screen.queryByRole("checkbox", { name: "Submit" })).not.toBeInTheDocument();

    await act(() => retry.onClick(toastClick()));
    expect(await screen.findByRole("checkbox", { name: "Submit" })).toBeVisible();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(lib.restoreProjectMilestone).toHaveBeenCalledTimes(2);
  });

  it.each([5900, 6100])("keeps partial Project Undo usable when its reply arrives at %i ms", async (replyAt) => {
    const thesis = project("one", "Thesis");
    projects.mockResolvedValueOnce({ rows: [thesis], more: false })
      .mockResolvedValueOnce({ rows: [], more: false })
      .mockResolvedValueOnce({ rows: [thesis], more: false });
    const rows = [milestone("a", "Draft", true, "2026-01-01")];
    milestones.mockResolvedValue({ rows, more: false });
    const snapshot = { project: thesis, milestones: rows };
    lib.deleteResearchProject.mockResolvedValue(snapshot);
    let rejectPartial!: (error: Error) => void;
    lib.restoreResearchProject.mockImplementationOnce(() => new Promise<void>((_, reject) => {
      rejectPartial = reject;
    })).mockResolvedValue(undefined);
    render(<ResearchProjects owner="owner" />);
    openProjects();
    fireEvent.change(await screen.findByRole("combobox"), { target: { value: "one" } });
    fireEvent.click(await screen.findByRole("button", { name: "Delete project" }));
    expect(await screen.findByText("No research projects yet.")).toBeVisible();
    await waitFor(() => expect(screen.getByRole("textbox", { name: "New project" })).toHaveFocus());
    const deletedAt = Number((toastSuccess.mock.lastCall?.[1] as Toast & { id: string }).id.split("-").at(-1)) - 6000;
    const now = vi.spyOn(Date, "now");
    try {
      expect(toastSuccess).toHaveBeenCalledWith("Project deleted", expect.anything());
      const first = (toastSuccess.mock.lastCall?.[1] as Toast).action;
      now.mockReturnValue(deletedAt + 5800);
      const click = toastClick();
      const inFlight = first.onClick(click);
      expect(click.preventDefault).toHaveBeenCalledOnce();
      expect(lib.restoreResearchProject).toHaveBeenCalledTimes(1);
      await first.onClick(toastClick());
      expect(lib.restoreResearchProject).toHaveBeenCalledTimes(1);

      now.mockReturnValue(deletedAt + replyAt);
      await act(async () => {
        rejectPartial(new Error("The project is back, but some milestones were not restored."));
        await inFlight;
      });
      expect((toastSuccess.mock.lastCall?.[1] as Toast).action.label).toBe("Retry Undo");
      expect(screen.getByRole("alert")).toHaveTextContent("The project is back, but some milestones were not restored.");
      now.mockReturnValue(deletedAt + 6200);
      await first.onClick(toastClick());
      expect(lib.restoreResearchProject).toHaveBeenCalledTimes(1);
      await undoLast("Retry Undo");
    } finally {
      now.mockRestore();
    }
    expect(lib.restoreResearchProject).toHaveBeenCalledTimes(2);
    expect(lib.restoreResearchProject).toHaveBeenCalledWith("owner", snapshot);
    expect(await screen.findByRole("checkbox", { name: "Draft" })).toBeChecked();
    expect(screen.getByRole("combobox", { name: "Research project" })).toHaveValue("one");
  });
});

describe("demo project note save focus", () => {
  async function beginBriefSave() {
    mode.demo = true;
    projects.mockResolvedValue({ rows: [project("one", "Thesis")], more: false });
    milestones.mockResolvedValue({ rows: [], more: false });
    let finish!: (value: string) => void;
    let fail!: (error: Error) => void;
    lib.setDemoProjectBrief.mockImplementation(() => new Promise<string>((resolve, reject) => {
      finish = resolve;
      fail = reject;
    }));
    render(<ResearchProjects owner="owner" />);
    openProjects();
    const picker = await screen.findByRole("combobox", { name: "Research project" });
    fireEvent.change(picker, { target: { value: "one" } });
    const brief = screen.getByRole("textbox", { name: "Project brief (optional)" });
    fireEvent.change(brief, { target: { value: "Draft" } });
    const save = screen.getByRole("button", { name: "Save brief" });
    save.focus();
    fireEvent.click(save);
    await waitFor(() => expect(lib.setDemoProjectBrief).toHaveBeenCalledTimes(1));
    expect(save).toHaveAttribute("aria-disabled", "true");
    expect(save).toHaveFocus();
    fireEvent.click(save);
    expect(lib.setDemoProjectBrief).toHaveBeenCalledTimes(1);
    return { picker, brief, finish, fail };
  }

  it.each(["success", "failure", "stay"] as const)("preserves the user's next focus during a delayed save (%s)", async (result) => {
    const { picker, brief, finish, fail } = await beginBriefSave();
    const rejected = result === "failure";
    if (result !== "stay") picker.focus();
    await act(async () => {
      if (rejected) fail(new Error("Brief save failed"));
      else finish("Draft");
    });
    expect(screen.getByText(rejected ? "Brief save failed" : "Project brief saved.")).toBeVisible();
    expect(result === "stay" ? brief : picker).toHaveFocus();
  });

  it.each(["success", "failure"] as const)("preserves deliberately moved body focus during a delayed save (%s)", async (result) => {
    const { picker, finish, fail } = await beginBriefSave();
    picker.focus();
    picker.blur();
    expect(document.body).toHaveFocus();
    const rejected = result === "failure";
    await act(async () => {
      if (rejected) fail(new Error("Brief save failed"));
      else finish("Draft");
    });
    expect(screen.getByText(rejected ? "Brief save failed" : "Project brief saved.")).toBeVisible();
    expect(document.body).toHaveFocus();
  });
});
