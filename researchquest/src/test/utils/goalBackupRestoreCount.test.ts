// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { demoSupabase, resetDemoTablesToSeed } from "../../lib/demoSupabase";
import { importData } from "../../utils/import";
import type { ResearchGoal } from "../../types/database";
import { toast } from "sonner";

const { beforeGoalWrite } = vi.hoisted(() => ({ beforeGoalWrite: vi.fn() }));
vi.mock("sonner", () => ({ toast: { loading: vi.fn(), success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock("../../lib/supabase", () => ({
  supabase: {
    // Exercise the sequential writer used where the restore function is not deployed.
    rpc: async () => ({ data: null, error: { code: "PGRST202" } }),
    from(table: string) {
      const query = demoSupabase.from(table);
      if (table !== "research_goals") return query;
      const upsert = query.upsert.bind(query);
      return Object.assign(query, { upsert: (...args: Parameters<typeof query.upsert>) => {
        const write = upsert(...args);
        const select = write.select.bind(write);
        return { select: async (columns: string) => {
          await beforeGoalWrite();
          return select(columns);
        } };
      } });
    },
  },
}));

const A = "synthetic-source";
const B = "synthetic-destination";
const id1 = "dbfc5088-e6a0-42e0-87e0-cd08112a4932";
const id2 = "1ee68463-cfa7-4d77-a86b-ccab99ea9b71";
const makeGoal = (id: string, user_id: string, title: string): ResearchGoal => ({
  id, user_id, title, description: null, target_date: null, progress: 2, target_value: 10,
  progress_source: "manual", status: "active",
  created_at: "2026-12-01T10:00:00Z", updated_at: "2026-12-01T10:00:00Z",
});
const file = (...researchGoals: ResearchGoal[]) => {
  const body = JSON.stringify({
    metadata: { appName: "ResearchQuest", version: "1.0" },
    notes: [], papers: [], tasks: [], ideas: [], topics: [], researchGoals,
  });
  const result = new File([body], "synthetic-goals.json");
  result.text = async () => body;
  return result;
};
const owned = async (id: string) => (await demoSupabase.from("research_goals").select("id,title").eq("user_id", id)).data;

beforeEach(() => {
  resetDemoTablesToSeed();
  beforeGoalWrite.mockReset();
  vi.mocked(toast.warning).mockClear();
});
afterEach(resetDemoTablesToSeed);

it("reports only the row inserted for the destination, and leaves unseen collisions neutral", async () => {
  await demoSupabase.from("research_goals").insert(makeGoal(id1, A, "Source-owned existing record"));
  const result = await importData(file(makeGoal(id1.toUpperCase(), B, "Unseen conflict"), makeGoal(id2, B, "New destination goal")), B);
  expect(result).toEqual({ success: true, imported: 1, skipped: 0, notRestored: 1, tables: expect.any(Object) });
  expect(await owned(B)).toEqual([{ id: id2, title: "New destination goal" }]);
  expect(await owned(A)).toEqual([{ id: id1, title: "Source-owned existing record" }]);
  expect(toast.warning).toHaveBeenCalledWith(
    "Imported 1 record. 1 research goal was not restored.",
    expect.anything(),
  );
});

it("counts a racing destination insert as preserved, not imported", async () => {
  beforeGoalWrite.mockImplementationOnce(async () => {
    await demoSupabase.from("research_goals").insert(makeGoal(id1, B, "Newer destination title"));
  });
  const original = file(makeGoal(id1, B, "Older backup title"));
  expect(await importData(original, B)).toEqual({ success: true, imported: 0, skipped: 1, tables: expect.any(Object) });
  expect(await owned(B)).toEqual([{ id: id1, title: "Newer destination title" }]);
  expect(await importData(original, B)).toEqual({ success: true, imported: 0, skipped: 1, tables: expect.any(Object) });
  expect(toast.warning).not.toHaveBeenCalled();
});

it("restores topic links when the database refuses the goals, and names the goals each time", async () => {
  beforeGoalWrite.mockRejectedValue(new Error("column progress_source does not exist"));
  const stamp = "2026-12-01T10:00:00Z";
  const topic = "0b6b0a52-6a7c-4a9e-9d53-6f6d5a1f1c01";
  const note = "0b6b0a52-6a7c-4a9e-9d53-6f6d5a1f1c02";
  const body = JSON.stringify({
    metadata: { appName: "ResearchQuest", version: "1.0" }, papers: [], tasks: [], ideas: [],
    topics: [{ id: topic, name: "Synthetic topic", description: "", created_at: stamp, updated_at: stamp }],
    notes: [{ id: note, title: "Synthetic note", markdown_body: "", created_at: stamp, updated_at: stamp }],
    topicNotes: [{ id: "0b6b0a52-6a7c-4a9e-9d53-6f6d5a1f1c03", topic_id: topic, note_id: note, created_at: stamp }],
    researchGoals: [makeGoal(id1, B, "Refused goal")],
  });
  const backup = new File([body], "synthetic-links.json");
  backup.text = async () => body;

  expect(await importData(backup, B)).toEqual({
    success: false,
    error: "Already imported 3 records. The research goals could not be restored. The rest of the file is in your library.",
  });
  expect(await importData(backup, B)).toEqual({
    success: false, error: "The research goals could not be restored. The rest of the file is in your library.",
  });
  expect((await demoSupabase.from("topic_notes").select("note_id").eq("topic_id", topic)).data).toEqual([{ note_id: note }]);
});
