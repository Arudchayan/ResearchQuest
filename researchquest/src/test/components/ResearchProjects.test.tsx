import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ResearchProjects from "../../components/projects/ResearchProjects";

const { projects, milestones, canRename, rename } = vi.hoisted(() => ({
  projects: vi.fn(), milestones: vi.fn(), canRename: vi.fn(), rename: vi.fn(),
}));
vi.mock("../../lib/researchProjects", () => ({
  readResearchProjects: projects, readProjectMilestones: milestones,
  canRenameResearchProjects: canRename, renameResearchProject: rename,
}));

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
  canRename.mockReset().mockReturnValue(false);
  rename.mockReset();
  projects.mockReset();
  milestones.mockReset();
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
});
