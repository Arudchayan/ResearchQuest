// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { exportData } from "../../utils/export";

const { from, rpc } = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock("../../lib/supabase", () => ({ supabase: { from, rpc } }));
const input = { userId: "1cf0cefe-ab7f-4a37-a708-570bf0b53726", user: null, notes: [], ideas: [], papers: [], tasks: [], topics: [] };

afterEach(() => { vi.restoreAllMocks(); from.mockReset(); rpc.mockReset(); });

it("does not download after a later-page goal read fails", async () => {
  const goal = { id: "8269ac33-87c9-4b0a-8e5d-4b4110f3384e", user_id: input.userId };
  const range = vi.fn()
    .mockResolvedValueOnce({ data: [goal], count: 2, error: null })
    .mockResolvedValueOnce({ data: null, count: null, error: { message: "offline" } });
  from.mockImplementation((table) => ({ select: () => ({
    eq: () => table === "research_goals"
      ? { order: () => ({ range }) }
      : { order: () => ({ range: async () => ({ data: [], count: 0, error: null }) }) },
  }) }));
  const create = vi.spyOn(URL, "createObjectURL");
  await expect(exportData({ ...input, includeResearchGoals: true })).rejects.toThrow("complete backup of research_goals");
  expect(range).toHaveBeenCalledTimes(2);
  expect(create).not.toHaveBeenCalled();
});

it("does not read goals for an explicitly excluded collection", async () => {
  from.mockReturnValue({ select: () => ({ eq: () => ({ order: () => ({ range: async () => ({ data: [], count: 0, error: null }) }) }) }) });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  const create = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:goal-excluded");
  await exportData({ ...input, includeResearchGoals: false });
  expect(from).not.toHaveBeenCalledWith("research_goals");
  const file = create.mock.lastCall?.[0] as Blob;
  expect(JSON.parse(await file.text())).not.toHaveProperty("researchGoals");
});

const fullBackup = {
  user: { id: input.userId }, notes: [], papers: [], ideas: [], tasks: [], topics: [],
  topicNotes: [], topicPapers: [], topicIdeas: [], topicQuests: [],
  researchProjects: [], researchMilestones: [],
};
const exampleGoal = {
  id: "8269ac33-87c9-4b0a-8e5d-4b4110f3384e", user_id: input.userId, title: "Owner goal",
  description: null, target_date: null, target_value: 10, progress: 2, status: "active",
  progress_source: "manual", created_at: "2026-12-01T10:00:00Z", updated_at: "2026-12-01T10:00:00Z",
};

it("exports goals from the same canonical snapshot without a second query", async () => {
  rpc.mockResolvedValue({ data: { ...fullBackup, researchGoals: [exampleGoal] }, error: null });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  const create = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:goal-snapshot");
  await expect(exportData({ ...input, completeWorkspace: true, includeResearchGoals: true }))
    .resolves.toMatchObject({ unverified: false });
  expect(from).not.toHaveBeenCalled();
  const backup = JSON.parse(await (create.mock.lastCall?.[0] as Blob).text());
  expect(backup.researchGoals).toEqual([exampleGoal]);
  expect(backup.metadata).toHaveProperty("consistency", "verified");
});

it("warns when an older canonical snapshot has to read goals separately", async () => {
  rpc.mockResolvedValue({ data: fullBackup, error: null });
  from.mockReturnValue({ select: () => ({ eq: () => ({ order: () => ({
    range: async () => ({ data: [{ ...exampleGoal, progress_source: undefined }], count: 1, error: null }),
  }) }) }) });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  const create = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:goal-unverified");
  await expect(exportData({ ...input, completeWorkspace: true, includeResearchGoals: true }))
    .resolves.toMatchObject({ unverified: true });
  const backup = JSON.parse(await (create.mock.lastCall?.[0] as Blob).text());
  expect(backup.researchGoals).toEqual([exampleGoal]);
  expect(backup.metadata.consistency).toBe("unverified");
});

it.each(["PGRST205", "42P01"])("downloads an unverified backup if Goals is not deployed (%s)", async (code) => {
  rpc.mockResolvedValue({ data: fullBackup, error: null });
  const range = vi.fn().mockResolvedValue({
    data: null, count: null, error: { code, message: 'relation "public.research_goals" does not exist' },
  });
  from.mockReturnValue({ select: () => ({ eq: () => ({ order: () => ({ range }) }) }) });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  const create = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:old-schema-backup");
  await expect(exportData({ ...input, completeWorkspace: true, includeResearchGoals: true }))
    .resolves.toMatchObject({ unverified: true });
  expect(range).toHaveBeenCalledOnce();
  const backup = JSON.parse(await (create.mock.lastCall?.[0] as Blob).text());
  expect(backup).toMatchObject({ metadata: { consistency: "unverified" }, notes: [] });
  expect(backup).not.toHaveProperty("researchGoals");
});

it.each(["42501", "57014"])("does not mistake Goal read errors for missing schema (%s)", async (code) => {
  rpc.mockResolvedValue({ data: fullBackup, error: null });
  from.mockReturnValue({ select: () => ({ eq: () => ({ order: () => ({
    range: async () => ({ data: null, count: null, error: { code, message: "read failed" } }),
  }) }) }) });
  const create = vi.spyOn(URL, "createObjectURL");
  await expect(exportData({ ...input, completeWorkspace: true, includeResearchGoals: true }))
    .rejects.toThrow("complete backup of research_goals");
  expect(create).not.toHaveBeenCalled();
});
