import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renameResearchProject } from "../../lib/researchProjects";

const { from, update, eq, select, maybeSingle } = vi.hoisted(() => ({
  from: vi.fn(), update: vi.fn(), eq: vi.fn(), select: vi.fn(), maybeSingle: vi.fn(),
}));
vi.mock("../../lib/supabase", () => ({ isDemoMode: false, supabase: { from } }));
const project = { id: "project", user_id: "owner", name: "Thesis", status: "active", start_date: null, target_date: null };

beforeEach(() => {
  vi.resetAllMocks();
  from.mockReturnValue({ update });
  update.mockReturnValue({ eq });
  eq.mockReturnValue({ eq, select });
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
