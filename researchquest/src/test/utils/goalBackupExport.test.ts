import { afterEach, expect, it, vi } from "vitest";
import { exportData } from "../../utils/export";

const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("../../lib/supabase", () => ({ supabase: { from } }));
const input = { userId: "owner", user: null, notes: [], ideas: [], papers: [], tasks: [], topics: [] };

afterEach(() => { vi.restoreAllMocks(); from.mockReset(); });

it("does not download after a later-page goal read fails", async () => {
  const goal = { id: "8269ac33-87c9-4b0a-8e5d-4b4110f3384e", user_id: input.userId };
  const range = vi.fn()
    .mockResolvedValueOnce({ data: [goal], count: 2, error: null })
    .mockResolvedValueOnce({ data: null, count: null, error: { message: "offline" } });
  from.mockImplementation((table) => ({ select: () => ({
    eq: () => table === "research_goals"
      ? { order: () => ({ range }) }
      : Promise.resolve({ data: [], error: null }),
  }) }));
  const create = vi.spyOn(URL, "createObjectURL");
  await expect(exportData(input)).rejects.toThrow("complete backup of research_goals");
  expect(range).toHaveBeenCalledTimes(2);
  expect(create).not.toHaveBeenCalled();
});

it("does not read goals for an explicitly excluded collection", async () => {
  from.mockReturnValue({ select: () => ({ eq: async () => ({ data: [], error: null }) }) });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  const create = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:goal-excluded");
  await exportData({ ...input, includeResearchGoals: false });
  expect(from).not.toHaveBeenCalledWith("research_goals");
  const file = create.mock.lastCall?.[0] as Blob;
  expect(JSON.parse(await file.text())).not.toHaveProperty("researchGoals");
});
