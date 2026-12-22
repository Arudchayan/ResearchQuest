import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockSupabaseClient } from "../mocks/supabase";

vi.mock("../../lib/supabase", () => ({ supabase: mockSupabaseClient, isDemoMode: false }));
vi.mock("sonner", () => ({ toast: { loading: vi.fn(), success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

import { findEligibleTopicLinks } from "../../utils/backupTopicLinks";
import { importData } from "../../utils/import";

const userId = "user-1";

/** Target workspace holding exactly these ids per table. */
function targetHolds(stored: Record<string, string[]>, upserts: Record<string, unknown[]> = {}) {
  mockSupabaseClient.from.mockImplementation(((table: string) => {
    const builder: Record<string, unknown> = {};
    builder.select = vi.fn(() => builder);
    builder.eq = vi.fn(() => builder);
    builder.in = vi.fn((_column: string, ids: string[]) =>
      Promise.resolve({ data: (stored[table] ?? []).filter((id) => ids.includes(id)).map((id) => ({ id })), error: null }));
    builder.upsert = vi.fn((rows: unknown[]) => {
      upserts[table] = [...(upserts[table] ?? []), ...rows];
      return Promise.resolve({ error: null, count: rows.length });
    });
    return builder;
  }) as never);
}

const link = { id: "l1", topic_id: "t1", note_id: "n1", created_at: "2025-01-01T00:00:00Z" };

describe("findEligibleTopicLinks", () => {
  beforeEach(() => vi.clearAllMocks());

  it("skips connections to records left out of the restore", async () => {
    targetHolds({});
    const result = await findEligibleTopicLinks({
      topics: [{ id: "t1" }], notes: [], papers: [], ideas: [],
      topicNotes: [link], topicPapers: [{ topic_id: "t1", paper_id: "p1" }], topicIdeas: [],
    }, userId);
    expect(result).toMatchObject({ topicNotes: [], topicPapers: [], skipped: 2 });
  });

  it("keeps connections whose endpoints are imported or already stored, without extra reads", async () => {
    targetHolds({ notes: ["n1"] });
    const stored = await findEligibleTopicLinks({
      topics: [{ id: "t1" }], notes: [], papers: [], ideas: [], topicNotes: [link],
    }, userId);
    expect(stored.topicNotes).toEqual([link]);
    expect(stored.skipped).toBe(0);

    mockSupabaseClient.from.mockClear();
    const imported = await findEligibleTopicLinks({
      topics: [{ id: "t1" }], notes: [{ id: "n1" }], papers: [], ideas: [], topicNotes: [link],
    }, userId);
    expect(imported.topicNotes).toEqual([link]);
    expect(mockSupabaseClient.from).not.toHaveBeenCalled();
  });

  it("skips a connection whose topic is neither imported nor stored", async () => {
    targetHolds({ notes: ["n1"] });
    const result = await findEligibleTopicLinks({ topics: [], notes: [], papers: [], ideas: [], topicNotes: [link] }, userId);
    expect(result.skipped).toBe(1);
  });
});

describe("importData topic connections", () => {
  beforeEach(() => vi.clearAllMocks());

  beforeEach(() => {
    // The atomic workspace RPC is unavailable here, so the table writers run.
    mockSupabaseClient.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202" } } as never);
  });

  const backup = (overrides: Record<string, unknown>) => {
    const json = JSON.stringify({
      metadata: { appName: "ResearchQuest", version: "1.0", timestamp: "" },
      notes: [], papers: [], ideas: [], tasks: [], topics: [{ id: "t1", name: "Topic" }],
      topicNotes: [link], topicPapers: [], topicIdeas: [],
      ...overrides,
    });
    const file = new File([json], "backup.json");
    file.text = vi.fn().mockResolvedValue(json);
    return file;
  };

  it("restores topics only and writes no link to an excluded note", async () => {
    const upserts: Record<string, unknown[]> = {};
    targetHolds({}, upserts);
    const result = await importData(backup({}), userId);
    expect(result).toMatchObject({ success: true, imported: 1, skippedConnections: 1 });
    expect(upserts.topics).toHaveLength(1);
    expect(upserts.topic_notes).toBeUndefined();
  });

  it("writes the link when the note already exists in the target", async () => {
    const upserts: Record<string, unknown[]> = {};
    targetHolds({ notes: ["n1"] }, upserts);
    const result = await importData(backup({}), userId);
    expect(result).toMatchObject({ success: true, imported: 2, connections: 1 });
    expect(upserts.topic_notes).toHaveLength(1);
  });

  it("sends only eligible connections to the atomic restore function", async () => {
    targetHolds({});
    mockSupabaseClient.rpc.mockResolvedValue({ data: { imported: 1, skipped: 0, notRestored: 0 }, error: null } as never);
    const result = await importData(backup({}), userId);
    expect(result).toMatchObject({ success: true, imported: 1, skippedConnections: 1 });
    const plan = mockSupabaseClient.rpc.mock.calls.find(([name]) => name === "restore_workspace_backup")![1] as { p_data: Record<string, unknown[]> };
    expect(plan.p_data.topics).toHaveLength(1);
    expect(plan.p_data.topic_notes).toEqual([]);
  });
});
