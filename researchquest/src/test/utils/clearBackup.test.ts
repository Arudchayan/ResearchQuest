import { beforeEach, describe, expect, it, vi } from "vitest";
import { downloadClearBackup } from "../../utils/clearBackup";
import { importData } from "../../utils/import";

const { download, from, rpc } = vi.hoisted(() => ({ download: vi.fn(), from: vi.fn(), rpc: vi.fn() }));
vi.mock("../../lib/supabase", () => ({ supabase: { from, rpc } }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), loading: vi.fn(), success: vi.fn() } }));
vi.mock("../../utils/export", () => ({ downloadBackup: download }));

const quest = { id: "quest", user_id: "owner", topic_id: "topic", objective: "Review", target_count: 3,
  progress_count: 2, due_date: "2027-01-05", status: "active", created_at: "2026-12-07", updated_at: "2026-12-08" };
const rows: Record<string, { id: string; user_id: string; name?: string }[]> = {
  topics: [{ id: "topic", user_id: "owner", name: "Topic" }],
  notes: [{ id: "note-a", user_id: "owner" }, { id: "note-b", user_id: "owner" }],
  topic_quests: [quest],
};
const fingerprint = "a".repeat(64);
const snapshot = {
  fingerprint,
  rows: { notes: rows.notes, papers: [], ideas: [], tasks: [], topics: rows.topics,
    topicNotes: [], topicPapers: [], topicIdeas: [], topicQuests: rows.topic_quests },
};
let destination: Map<string, Map<string, unknown>>;
const writes: string[] = [];

beforeEach(() => {
  vi.clearAllMocks();
  rpc.mockReset().mockImplementation(async (name: string) => name === "restore_workspace_backup"
    ? { data: null, error: { code: "PGRST202" } } : { data: snapshot, error: null });
  destination = new Map();
  writes.length = 0;
  from.mockImplementation((table: string) => ({
    select: () => ({
      in: (_column: string, ids: string[]) => ({ count: ids.filter(id => destination.get(table)?.has(id)).length, error: null }),
    }),
    upsert: (records: { id: string }[], options: { ignoreDuplicates: boolean; count?: "exact" }) => {
      writes.push(table);
      const target = destination.get(table) ?? new Map();
      if (table === "topic_quests" && !destination.get("topics")?.size) throw new Error("missing parent");
      let affected = 0;
      for (const record of records) {
        if (options.ignoreDuplicates && target.has(record.id)) continue;
        target.set(record.id, record);
        affected++;
      }
      destination.set(table, target);
      return { count: options.count === "exact" ? affected : null, error: null };
    },
  }));
});

function jsonFile(payload: unknown) {
  const json = JSON.stringify(payload);
  const file = new File([json], "backup.json");
  Object.defineProperty(file, "text", { value: async () => json });
  return file;
}

describe("backup before clear", () => {
  it("downloads a coherent snapshot, restores the quest after its topic and preserves it on repeat", async () => {
    const receipt = await downloadClearBackup("owner");
    expect(rpc).toHaveBeenCalledExactlyOnceWith("research_clear_snapshot");
    expect(receipt).toMatchObject({ ownerId: "owner", fingerprint });
    const [backup, options] = download.mock.calls[0];
    expect(options).toEqual({ requireRestorable: true });
    expect(receipt.counts).toEqual({ notes: 2, papers: 0, ideas: 0, tasks: 0, topics: 1, connections: 0, quests: 1 });
    expect(backup.notes).toHaveLength(2);
    expect(backup.topicQuests).toEqual([quest]);
    const file = jsonFile({ ...backup, metadata: { version: "1.0", appName: "ResearchQuest" } });
    expect(await importData(file, "destination")).toEqual({
      success: true, imported: 4, skipped: 0,
      tables: {
        topics: { added: 1, alreadyPresent: 0 },
        notes: { added: 2, alreadyPresent: 0 },
        topic_quests: { added: 1, alreadyPresent: 0 },
      },
    });
    expect(writes).toEqual(["topics", "notes", "topic_quests"]);
    const [topicId] = destination.get("topics")!.keys();
    expect([...destination.get("topic_quests")!.values()]).toEqual([
      { ...quest, id: expect.any(String), topic_id: topicId, user_id: "destination" },
    ]);
    expect(await importData(file, "destination")).toEqual({
      success: true, imported: 0, skipped: 4,
      tables: {
        topics: { added: 0, alreadyPresent: 1 },
        notes: { added: 0, alreadyPresent: 2 },
        topic_quests: { added: 0, alreadyPresent: 1 },
      },
    });
    expect(destination.get("topic_quests")?.size).toBe(1);
  });
  it("does not download an incomplete or failed snapshot and retries normally", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: new Error("fixture") });
    await expect(downloadClearBackup("owner")).rejects.toThrow(/complete backup/);
    rpc.mockResolvedValueOnce({ data: { ...snapshot, rows: { ...snapshot.rows, notes: undefined } }, error: null });
    await expect(downloadClearBackup("owner")).rejects.toThrow(/incomplete/);
    expect(download).not.toHaveBeenCalled();
    expect(writes).toEqual([]);
    await downloadClearBackup("owner");
    expect(download).toHaveBeenCalledTimes(1);
  });
  it("accepts legacy version 1.0 without quests and rejects duplicate quest rows before writing", async () => {
    const backup = { metadata: { version: "1.0", appName: "ResearchQuest" }, notes: [], papers: [], ideas: [], tasks: [], topics: [] };
    expect(await importData(jsonFile(backup), "destination")).toEqual({ success: true, imported: 0, skipped: 0 });
    expect((await importData(jsonFile({ ...backup, topicQuests: [quest, quest] }), "destination")).success).toBe(false);
    expect(writes).toEqual([]);
  });
});
