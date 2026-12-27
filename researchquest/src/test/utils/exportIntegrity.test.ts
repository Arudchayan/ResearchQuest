// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { exportData } from "../../utils/export";

const { from, rpc } = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock("../../lib/supabase", () => ({ supabase: { from, rpc } }));

const userId = "a1234567-1234-4123-8123-123456789abc";
const input = { userId, user: null, notes: [], papers: [], ideas: [], tasks: [], topics: [] };
const reads = (failing: string[]) => from.mockImplementation((table: string) => ({
  select: () => ({ eq: () => ({ order: () => ({ range: async () => failing.includes(table)
    ? { data: null, count: null, error: { message: "boom" } } : { data: [], count: 0, error: null } }) }) }),
}));
const download = async () => JSON.parse(await (vi.mocked(URL.createObjectURL).mock.lastCall?.[0] as Blob).text());

beforeEach(() => {
  from.mockReset();
  rpc.mockReset();
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test");
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("selected export relationships", () => {
  it.each(["topic_notes", "topic_papers", "topic_ideas"])("downloads nothing when %s cannot be read, then succeeds on retry", async (table) => {
    reads([table]);
    await expect(exportData(input)).rejects.toThrow(new RegExp(`${table}.*No backup was downloaded`));
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    reads([]);
    await expect(exportData(input)).resolves.toMatchObject({ unverified: false });
    const payload = await download();
    expect(payload).toMatchObject({ topicNotes: [], topicPapers: [], topicIdeas: [] });
  });
});

describe("backup manifest", () => {
  it("records an excluded collection differently from a selected empty one", async () => {
    reads([]);
    await exportData({ ...input, included: { ideas: false, tasks: true } });
    const { metadata } = await download();
    expect(metadata.manifest.ideas).toEqual({ included: false, count: 0 });
    expect(metadata.manifest.tasks).toEqual({ included: true, count: 0 });
    expect(metadata.manifest.researchGoals.included).toBe(false);
  });

  it("records counts for included collections", async () => {
    reads([]);
    await exportData({ ...input, notes: [{ id: "n" } as never], included: { notes: true } });
    expect((await download()).metadata.manifest.notes).toEqual({ included: true, count: 1 });
  });
});
