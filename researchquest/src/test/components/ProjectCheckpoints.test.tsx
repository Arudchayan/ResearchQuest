import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProjectCheckpoints } from "../../components/dashboard/ProjectCheckpoints";
import type { ResearchProject, ProjectMilestone } from "../../lib/researchProjects";

const reads = vi.hoisted(() => ({ projects: vi.fn(), milestones: vi.fn() }));
vi.mock("../../lib/researchProjects", () => ({
  readResearchProjects: reads.projects, readProjectMilestones: reads.milestones,
}));

const project = (id: string, target: string | null, status = "active", owner = "alice"): ResearchProject => ({
  id, user_id: owner, name: id, status, target_date: target, start_date: null,
});
const milestone = (id: string, projectId: string, completed: boolean, owner = "alice"): ProjectMilestone => ({
  id, user_id: owner, project_id: projectId, title: id, completed,
});
const show = () => fireEvent.click(screen.getByRole("button", { name: "Show checkpoints" }));
const card = (name: string) => within(screen.getByText(name, { exact: true }).closest("li")!);
const defer = <T,>() => {
  let finish!: (value: T) => void;
  const promise = new Promise<T>((resolve) => { finish = resolve; });
  return { promise, finish };
};

describe("Today project checkpoints", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    reads.projects.mockResolvedValue({ rows: [], more: false });
    reads.milestones.mockResolvedValue({ rows: [], more: false });
  });

  it("loads only after explicit opening, navigates to Projects, and refreshes on reopen", async () => {
    const onProjects = vi.fn();
    render(<ProjectCheckpoints owner="alice" onProjects={onProjects} />);
    expect(reads.projects).not.toHaveBeenCalled();
    expect(reads.milestones).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Open Topics & projects" }));
    expect(onProjects).toHaveBeenCalledTimes(1);
    show();
    expect(await screen.findByText("No active projects.")).toBeVisible();
    expect(reads.projects).toHaveBeenCalledWith("alice");
    fireEvent.click(screen.getByRole("button", { name: "Hide checkpoints" }));
    expect(screen.queryByText("No active projects.")).not.toBeInTheDocument();
    show();
    expect(await screen.findByText("No active projects.")).toBeVisible();
    expect(reads.projects).toHaveBeenCalledTimes(2);
  });

  it("shows three earliest dated active projects and never requests hidden, archived or completed ones", async () => {
    reads.projects.mockResolvedValue({ rows: [
      project("Undated", null), project("Later", "2027-04-01"), project("Archived", "2026-01-01", "archived"),
      project("First", "2027-01-01"), project("Second", "2027-02-01"),
      project("Complete", "2026-01-01", "completed"), project("Invalid date", "2027-02-30"),
    ], more: false });
    reads.milestones.mockImplementation(async (_owner, id) => ({ rows: [milestone("x", id, true), milestone("y", id, false)], more: false }));
    render(<ProjectCheckpoints owner="alice" onProjects={vi.fn()} />); show();
    expect(await screen.findByText("Showing 3 of 5 active projects. Open Topics & projects for the full list.")).toBeVisible();
    expect(screen.getAllByRole("listitem").map((row) => within(row).getByText(/^(First|Second|Later)$/).textContent)).toEqual(["First", "Second", "Later"]);
    expect(await card("First").findByText("1 of 2 milestones complete.")).toBeVisible();
    expect(reads.milestones.mock.calls).toEqual([["alice", "First"], ["alice", "Second"], ["alice", "Later"]]);
  });

  it("describes incomplete project lists and truncated milestone lists without guessing totals", async () => {
    reads.projects.mockResolvedValue({ rows: [project("Capped", null)], more: true });
    reads.milestones.mockResolvedValue({ rows: [milestone("m", "Capped", true)], more: true });
    render(<ProjectCheckpoints owner="alice" onProjects={vi.fn()} />); show();
    expect(await screen.findByText("Only 1 project was checked; more may be active.")).toBeVisible();
    expect(await card("Capped").findByText("1 of the first 1 milestones complete (more milestones not shown).")).toBeVisible();
    expect(screen.queryByText("1 of 1 milestones complete.")).not.toBeInTheDocument();
  });

  it("does not call a partially read inactive list empty", async () => {
    reads.projects.mockResolvedValue({ rows: [project("Archived", null, "archived")], more: true });
    render(<ProjectCheckpoints owner="alice" onProjects={vi.fn()} />); show();
    expect(await screen.findByText("No active projects in the checked list.")).toBeVisible();
    expect(screen.queryByText("No active projects.")).not.toBeInTheDocument();
    expect(reads.milestones).not.toHaveBeenCalled();
  });

  it("reports a project failure, refreshes and retains focus on the refresh control", async () => {
    reads.projects.mockRejectedValueOnce(new Error("unavailable")).mockResolvedValueOnce({ rows: [project("Retry", null)], more: false });
    render(<ProjectCheckpoints owner="alice" onProjects={vi.fn()} />); show();
    expect(await screen.findByText("Projects unavailable. Refresh to retry.")).toBeVisible();
    const refresh = screen.getByRole("button", { name: "Refresh checkpoints" });
    refresh.focus(); fireEvent.click(refresh);
    expect(await screen.findByText("Retry")).toBeVisible();
    expect(await card("Retry").findByText("No milestones yet.")).toBeVisible();
    expect(refresh).toHaveFocus();
  });

  it("isolates failed or pending milestone reads from successful rows", async () => {
    reads.projects.mockResolvedValue({ rows: [project("Good", null), project("Bad", null), project("Slow", null)], more: false });
    const slow = defer<{ rows: ProjectMilestone[]; more: boolean }>();
    reads.milestones.mockImplementation((_owner, id) => id === "Good"
      ? Promise.resolve({ rows: [milestone("g", "Good", true)], more: false })
      : id === "Bad" ? Promise.reject(new Error("unavailable")) : slow.promise);
    render(<ProjectCheckpoints owner="alice" onProjects={vi.fn()} />); show();
    expect(await screen.findByText("1 of 1 milestones complete.")).toBeVisible();
    expect(await card("Bad").findByText("Milestone progress unavailable. Refresh to retry.")).toBeVisible();
    expect(card("Slow").getByText("Loading milestones…")).toBeVisible();
    await act(async () => { slow.finish({ rows: [], more: false }); });
    expect(await card("Slow").findByText("No milestones yet.")).toBeVisible();
  });

  it("discards old-owner results, closes on account switch, and never renders foreign records", async () => {
    const old = defer<{ rows: ResearchProject[]; more: boolean }>();
    reads.projects.mockReturnValueOnce(old.promise).mockResolvedValueOnce({ rows: [project("Bob project", null, "active", "bob")], more: false });
    const { rerender } = render(<ProjectCheckpoints owner="alice" onProjects={vi.fn()} />); show();
    expect(await screen.findByText("Loading projects…")).toBeVisible();
    rerender(<ProjectCheckpoints owner="bob" onProjects={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Show checkpoints" })).toBeVisible();
    await act(async () => { old.finish({ rows: [project("Alice private", null)], more: false }); });
    expect(screen.queryByText("Alice private")).not.toBeInTheDocument();
    expect(reads.milestones).not.toHaveBeenCalled();
    show();
    expect(await screen.findByText("Bob project")).toBeVisible();
    expect(await screen.findByText("No milestones yet.")).toBeVisible();
    expect(reads.milestones).toHaveBeenCalledWith("bob", "Bob project");
  });

  it("ignores a late milestone result after refresh and keeps newer progress", async () => {
    const old = defer<{ rows: ProjectMilestone[]; more: boolean }>();
    reads.projects.mockResolvedValue({ rows: [project("Active", null)], more: false });
    reads.milestones.mockReturnValueOnce(old.promise).mockResolvedValueOnce({ rows: [milestone("new", "Active", false)], more: false });
    render(<ProjectCheckpoints owner="alice" onProjects={vi.fn()} />); show();
    expect(await screen.findByText("Loading milestones…")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Refresh checkpoints" }));
    expect(await screen.findByText("0 of 1 milestones complete.")).toBeVisible();
    await act(async () => { old.finish({ rows: [milestone("old", "Active", true)], more: false }); });
    expect(screen.getByText("0 of 1 milestones complete.")).toBeVisible();
    expect(screen.queryByText("1 of 1 milestones complete.")).not.toBeInTheDocument();
  });

  it("fails closed on foreign project or milestone rows", async () => {
    reads.projects.mockResolvedValueOnce({ rows: [project("Foreign", null, "active", "bob")], more: false })
      .mockResolvedValueOnce({ rows: [project("Own", null)], more: false });
    reads.milestones.mockResolvedValueOnce({ rows: [milestone("Foreign milestone", "Own", true, "bob")], more: false });
    render(<ProjectCheckpoints owner="alice" onProjects={vi.fn()} />); show();
    expect(await screen.findByText("Projects unavailable. Refresh to retry.")).toBeVisible();
    expect(screen.queryByText("Foreign")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Refresh checkpoints" }));
    expect(await screen.findByText("Own")).toBeVisible();
    expect(await card("Own").findByText("Milestone progress unavailable. Refresh to retry.")).toBeVisible();
    expect(screen.queryByText("1 of 1 milestones complete.")).not.toBeInTheDocument();
  });
});
