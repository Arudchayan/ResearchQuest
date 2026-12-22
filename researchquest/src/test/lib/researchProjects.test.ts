import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createResearchProject, deleteResearchProject, renameResearchProject, restoreResearchProject, restoreProjectMilestone, setMilestoneCompleted, setDemoProjectStatus, setDemoProjectDates, setDemoProjectBrief, setDemoMilestoneNote,
} from "../../lib/researchProjects";

const { from, update, eq, is, select, maybeSingle, workspace } = vi.hoisted(() => ({
  from: vi.fn(), update: vi.fn(), eq: vi.fn(), is: vi.fn(), select: vi.fn(), maybeSingle: vi.fn(),
  workspace: { demo: false },
}));
vi.mock("../../lib/supabase", () => ({ get isDemoMode() { return workspace.demo; }, supabase: { from } }));
const project = { id: "project", user_id: "owner", name: "Thesis", status: "active", start_date: null, target_date: null };

beforeEach(() => {
  workspace.demo = false;
  vi.resetAllMocks();
  from.mockReturnValue({ update });
  update.mockReturnValue({ eq });
  eq.mockReturnValue({ eq, is, select });
  is.mockReturnValue({ select });
  select.mockReturnValue({ maybeSingle });
  maybeSingle.mockResolvedValue({ data: { id: "project" }, error: null });
  vi.stubEnv("VITE_ENABLE_RESEARCH_PROJECT_EDITING", "true");
});
afterEach(() => vi.unstubAllEnvs());

describe("renameResearchProject", () => {
  it("sends only the trimmed name with owner, row and previous-name constraints", async () => {
    await renameResearchProject("owner", project, " New name ");
    expect(from).toHaveBeenCalledExactlyOnceWith("research_projects");
    expect(update).toHaveBeenCalledExactlyOnceWith({ name: "New name" });
    expect(eq.mock.calls).toEqual([["id", "project"], ["user_id", "owner"], ["name", "Thesis"]]);
  });
  it("never writes a no-op, blank name, another owner or a disabled workspace", async () => {
    await renameResearchProject("owner", project, " Thesis ");
    await expect(renameResearchProject("owner", project, " ")).rejects.toThrow("project name");
    await expect(renameResearchProject("different", project, "New name")).rejects.toThrow("isn’t available");
    vi.stubEnv("VITE_ENABLE_RESEARCH_PROJECT_EDITING", "");
    await expect(renameResearchProject("owner", project, "New name")).rejects.toThrow("isn’t available");
    expect(from).not.toHaveBeenCalled();
  });
  it("does not report success when a stale or deleted row matched nothing", async () => {
    maybeSingle.mockResolvedValue({ data: null, error: null });
    await expect(renameResearchProject("owner", project, "New name")).rejects.toThrow("changed");
    expect(update).toHaveBeenCalledTimes(1);
  });
});

describe("setDemoProjectStatus", () => {
  it("does not write while signed in, with a foreign owner, invalid status, or a no-op", async () => {
    await expect(setDemoProjectStatus("owner", project, "archived")).rejects.toThrow("isn’t available");
    workspace.demo = true;
    await expect(setDemoProjectStatus("other", project, "archived")).rejects.toThrow("isn’t available");
    await expect(setDemoProjectStatus("owner", project, "__proto__")).rejects.toThrow("Choose a project status");
    await setDemoProjectStatus("owner", project, "active");
    expect(from).not.toHaveBeenCalled();
  });

  it("writes only status, guards the stale value, and supports a null prior status", async () => {
    workspace.demo = true;
    await setDemoProjectStatus("owner", project, "archived");
    expect(update).toHaveBeenCalledExactlyOnceWith({ status: "archived" });
    expect(eq.mock.calls).toEqual([["id", "project"], ["user_id", "owner"], ["status", "active"]]);
    await setDemoProjectStatus("owner", { ...project, status: null }, "completed");
    expect(is).toHaveBeenCalledWith("status", null);
    maybeSingle.mockResolvedValue({ data: null, error: null });
    await expect(setDemoProjectStatus("owner", project, "completed")).rejects.toThrow("changed");
  });
});

describe("setDemoProjectDates", () => {
  const dated = { ...project, start_date: "2027-01-01", target_date: "2027-02-01" };
  it("rejects signed-in or foreign writes, impossible dates, and a backwards range", async () => {
    await expect(setDemoProjectDates("owner", dated, dated)).rejects.toThrow("isn’t available");
    workspace.demo = true;
    await expect(setDemoProjectDates("other", dated, dated)).rejects.toThrow("isn’t available");
    await expect(setDemoProjectDates("owner", dated, { ...dated, target_date: "2027-02-30" })).rejects.toThrow("valid");
    await expect(setDemoProjectDates("owner", dated, { ...dated, target_date: "2026-12-31" })).rejects.toThrow("before");
    await setDemoProjectDates("owner", dated, dated);
    expect(from).not.toHaveBeenCalled();
  });

  it("writes an explicit clear without resending the other date and guards both original fields", async () => {
    workspace.demo = true;
    await setDemoProjectDates("owner", dated, { ...dated, target_date: null });
    expect(update).toHaveBeenCalledExactlyOnceWith({ target_date: null });
    expect(eq.mock.calls).toEqual([
      ["id", "project"], ["user_id", "owner"], ["start_date", "2027-01-01"], ["target_date", "2027-02-01"],
    ]);
    maybeSingle.mockResolvedValue({ data: null, error: null });
    await expect(setDemoProjectDates("owner", dated, { ...dated, target_date: null })).rejects.toThrow("changed");
  });
});

describe("project and milestone writes", () => {
  type Call = [string, ...unknown[]];
  const calls: Call[][] = [];
  const results: unknown[] = [];
  function chain() {
    const log: Call[] = [];
    calls.push(log);
    const result = results.shift() ?? { data: null, error: null };
    const builder: Record<string, unknown> = {};
    for (const method of ["insert", "upsert", "update", "delete", "select", "eq", "order", "limit"]) {
      builder[method] = (...args: unknown[]) => { log.push([method, ...args]); return builder; };
    }
    builder.single = builder.maybeSingle = () => Promise.resolve(result);
    builder.then = (resolve?: (value: unknown) => unknown, reject?: (error: unknown) => unknown) =>
      (result instanceof Error ? Promise.reject(result) : Promise.resolve(result)).then(resolve, reject);
    return builder;
  }
  const milestone = { id: "m", user_id: "owner", project_id: "project", title: "Draft", completed: false };

  beforeEach(() => {
    calls.length = 0;
    results.length = 0;
    from.mockImplementation(() => chain());
  });

  it("creates a project with only the owner and trimmed name", async () => {
    results.push({ data: project, error: null });
    await expect(createResearchProject("owner", "  Thesis ")).resolves.toEqual(project);
    expect(calls[0][0]).toEqual(["insert", { user_id: "owner", name: "Thesis" }]);
    vi.stubEnv("VITE_ENABLE_RESEARCH_PROJECT_EDITING", "");
    await expect(createResearchProject("owner", "Thesis")).rejects.toThrow("isn’t available");
    expect(from).toHaveBeenCalledTimes(1);
  });

  it("checks a milestone off without sending XP and rejects another owner's row", async () => {
    results.push({ data: { ...milestone, completed: true }, error: null });
    await setMilestoneCompleted("owner", milestone, true);
    const [update, ...filters] = calls[0];
    expect(Object.keys(update[1] as object).sort()).toEqual(["completed", "completed_at"]);
    expect(filters.filter(([method]) => method === "eq")).toEqual([["eq", "id", "m"], ["eq", "user_id", "owner"]]);
    await expect(setMilestoneCompleted("other", milestone, true)).rejects.toThrow("isn’t available");
    results.push({ data: null, error: null });
    await expect(setMilestoneCompleted("owner", milestone, false)).rejects.toThrow("changed");
  });

  it.each([{ data: null, error: { message: "Lost response" } }, new Error("Lost response")])(
    "reconciles a lost restore reply without issuing an update or another insert: %j", async (lost) => {
    const saved = { ...milestone, description: "Keep this", xp_reward: 0, completed_at: null, created_at: "2026-01-01" };
    results.push(lost, { data: saved, error: null });
    await expect(restoreProjectMilestone("owner", saved)).resolves.toBeUndefined();
    expect(calls[0]).toEqual([["insert", saved]]);
    expect(calls[1].filter(([method]) => method === "eq")).toEqual([
      ["eq", "id", "m"], ["eq", "user_id", "owner"], ["eq", "project_id", "project"],
    ]);
  });

  it.each([null, { ...milestone, title: "Newer title" }, { ...milestone, user_id: "other" },
    { ...milestone, project_id: "different" }, { ...milestone, completed: true },
    { ...milestone, description: "New note" }])(
    "does not report success for an absent or conflicting restore: %j", async (data) => {
      results.push({ data: null, error: { message: "Lost response" } }, { data, error: null });
      await expect(restoreProjectMilestone("owner", milestone)).rejects.toThrow("Could not restore");
      expect(calls.flat().filter(([method]) => ["insert", "update"].includes(method))).toEqual([["insert", milestone]]);
    });

  it("captures milestones before an owner-scoped project delete and restores both on undo", async () => {
    results.push({ data: [milestone], error: null }, { data: project, error: null });
    const snapshot = await deleteResearchProject("owner", project);
    expect(snapshot).toEqual({ project, milestones: [milestone] });
    expect(calls[0]).toContainEqual(["eq", "project_id", "project"]);
    expect(calls[1][0]).toEqual(["delete"]);
    expect(calls[1].filter(([method]) => method === "eq")).toEqual([["eq", "id", "project"], ["eq", "user_id", "owner"]]);

    calls.length = 0;
    results.push({}, { data: project }, { data: [] }, {}, { data: [milestone] });
    await restoreResearchProject("owner", snapshot);
    expect(calls.map((log) => log[0][0])).toEqual(["upsert", "select", "select", "upsert", "select"]);
    expect(calls[3][0]).toEqual(["upsert", [milestone], { onConflict: "id", ignoreDuplicates: true }]);
    await expect(restoreResearchProject("owner", { project, milestones: [{ ...milestone, user_id: "other" }] }))
      .rejects.toThrow("isn’t available");

    results.push({ data: [], error: null }, { data: null, error: null });
    await expect(deleteResearchProject("owner", project)).rejects.toThrow("changed");
  });
  it("reports a partial restore, retries only the missing rows, and is idempotent", async () => {
    const second = { ...milestone, id: "other", title: "Second" };
    const deleted = { project, milestones: [milestone, second] };
    results.push({}, { data: project }, { data: [] }, new Error("child write rejected"), { data: [milestone] });
    await expect(restoreResearchProject("owner", deleted)).rejects.toThrow("some milestones were not restored");
    calls.length = 0;
    results.push({}, { data: project }, { data: [milestone] }, new Error("lost reply after commit"), { data: [second, milestone] });
    await expect(restoreResearchProject("owner", deleted)).resolves.toBeUndefined();
    expect(calls[3][0]).toEqual(["upsert", [second], { onConflict: "id", ignoreDuplicates: true }]);
    calls.length = 0;
    results.push({}, { data: project }, { data: [milestone, second] });
    await expect(restoreResearchProject("owner", deleted)).resolves.toBeUndefined();
    expect(calls.map((log) => log[0][0])).toEqual(["upsert", "select", "select"]);
  });

  it("does not restore children into a changed project or change newer milestone rows", async () => {
    const deleted = { project, milestones: [milestone] };
    results.push({}, { data: { ...project, name: "New name" } });
    await expect(restoreResearchProject("owner", deleted)).rejects.toThrow("existing data");
    expect(calls).toHaveLength(2);
    for (const existing of [
      { ...milestone, title: "Edited" },
      { ...milestone, id: "newer" },
    ]) {
      calls.length = 0;
      results.push({}, { data: project }, { data: [existing] });
      await expect(restoreResearchProject("owner", deleted)).rejects.toThrow("Existing rows were kept");
      expect(calls.map((log) => log[0][0])).toEqual(["upsert", "select", "select"]);
    }
  });
});

describe("setDemoProjectBrief", () => {
  it("writes only the brief, scopes the update, and clears to null", async () => {
    workspace.demo = true;
    expect(await setDemoProjectBrief("owner", project, " Read the sources ")).toBe("Read the sources");
    expect(update).toHaveBeenCalledExactlyOnceWith({ description: "Read the sources" });
    expect(eq.mock.calls).toEqual([["id", "project"], ["user_id", "owner"]]);
    expect(is).toHaveBeenCalledExactlyOnceWith("description", null);
    await setDemoProjectBrief("owner", { ...project, description: "Read the sources" }, "  ");
    expect(update).toHaveBeenLastCalledWith({ description: null });
    expect(eq).toHaveBeenLastCalledWith("description", "Read the sources");
  });

  it("never writes a no-op, oversized brief, foreign owner or signed-in project", async () => {
    await expect(setDemoProjectBrief("owner", project, "New brief")).rejects.toThrow("isn’t available");
    workspace.demo = true;
    await expect(setDemoProjectBrief("other", project, "New brief")).rejects.toThrow("isn’t available");
    await expect(setDemoProjectBrief("owner", project, "x".repeat(1001))).rejects.toThrow("1,000");
    await setDemoProjectBrief("owner", project, "  ");
    expect(from).not.toHaveBeenCalled();
  });

  it("does not report success if the description changed", async () => {
    workspace.demo = true;
    maybeSingle.mockResolvedValue({ data: null, error: null });
    await expect(setDemoProjectBrief("owner", project, "New brief")).rejects.toThrow("changed");
  });
});

describe("setDemoMilestoneNote", () => {
  const row = { id: "milestone", project_id: "project", user_id: "owner", title: "Draft", completed: true };
  it("writes only the note and scopes both save and explicit clear", async () => {
    workspace.demo = true;
    maybeSingle.mockResolvedValue({ data: { id: row.id }, error: null });
    expect(await setDemoMilestoneNote("owner", row, " Read sources ")).toBe("Read sources");
    expect(from).toHaveBeenCalledExactlyOnceWith("research_milestones");
    expect(update).toHaveBeenCalledExactlyOnceWith({ description: "Read sources" });
    expect(eq.mock.calls).toEqual([["id", row.id], ["user_id", "owner"], ["project_id", row.project_id]]);
    expect(is).toHaveBeenCalledWith("description", null);
    await setDemoMilestoneNote("owner", { ...row, description: "Read sources" }, "");
    expect(eq).toHaveBeenLastCalledWith("description", "Read sources");
    expect(update).toHaveBeenLastCalledWith({ description: null });
  });

  it("rejects stale, foreign, oversized and signed-in writes, and skips no-ops", async () => {
    await expect(setDemoMilestoneNote("owner", row, "New")).rejects.toThrow("isn’t available");
    workspace.demo = true;
    await expect(setDemoMilestoneNote("other", row, "New")).rejects.toThrow("isn’t available");
    await expect(setDemoMilestoneNote("owner", row, "x".repeat(1001))).rejects.toThrow("1,000");
    await setDemoMilestoneNote("owner", row, "  ");
    expect(from).not.toHaveBeenCalled();
    maybeSingle.mockResolvedValue({ data: null, error: null });
    await expect(setDemoMilestoneNote("owner", row, "New")).rejects.toThrow("changed");
  });
});
