import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockSupabaseClient } from "../mocks/supabase";

vi.mock("../../lib/supabase", () => ({ supabase: mockSupabaseClient, isDemoMode: false }));
vi.mock("sonner", () => ({ toast: { loading: vi.fn(), success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

import { importData } from "../../utils/import";

const userId = "user-1";
const backup = {
  metadata: { appName: "ResearchQuest", version: "1.0" },
  topics: [{ id: "t1", name: "Topic" }], notes: [{ id: "n1", markdown_body: "x" }],
  papers: [], ideas: [], tasks: [],
  topicNotes: [{ id: "l1", topic_id: "t1", note_id: "n1" }], topicPapers: [], topicIdeas: [],
};
const fileOf = (value: unknown) => new File([JSON.stringify(value)], "b.json", { type: "application/json" });

describe("importData through restore_workspace_backup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSupabaseClient.from.mockReset();
  });

  it("sends every collection in one call, owned by the signed-in account", async () => {
    mockSupabaseClient.rpc.mockResolvedValueOnce({ data: { imported: 2, skipped: 1 }, error: null } as never);
    expect(await importData(fileOf(backup), userId)).toEqual({ success: true, imported: 2, skipped: 1 });
    expect(mockSupabaseClient.rpc).toHaveBeenCalledTimes(1);
    const [name, args] = mockSupabaseClient.rpc.mock.calls[0] as [string, { p_data: Record<string, { user_id: string }[]> }];
    expect(name).toBe("restore_workspace_backup");
    expect(args.p_data.topics[0]!.user_id).toBe(userId);
    expect(args.p_data.topic_notes[0]).toMatchObject({ id: "l1", user_id: userId });
    expect(mockSupabaseClient.from).not.toHaveBeenCalledWith(expect.stringMatching(/^topic_notes$/));
  });

  it("restores an archived note with its archive state (#1135)", async () => {
    const archived = { ...backup, notes: [{ id: "n1", markdown_body: "x", archived_at: "2026-12-03T00:00:00Z" }] };
    mockSupabaseClient.rpc.mockResolvedValueOnce({ data: { imported: 3, skipped: 0 }, error: null } as never);
    await expect(importData(fileOf(archived), userId)).resolves.toMatchObject({ success: true });
    expect(mockSupabaseClient.rpc).toHaveBeenCalledWith("restore_workspace_backup", {
      p_data: expect.objectContaining({ notes: [{ id: "n1", markdown_body: "x", archived_at: "2026-12-03T00:00:00Z", user_id: userId }] }),
    });
  });

  it("reports a rolled-back restore as unchanged and writes nothing else", async () => {
    mockSupabaseClient.rpc.mockResolvedValueOnce({ data: null, error: { code: "23503", message: "fk" } } as never);
    const result = await importData(fileOf(backup), userId);
    expect(result).toMatchObject({ success: false, error: expect.stringContaining("Nothing was imported") });
    expect(mockSupabaseClient.from).not.toHaveBeenCalled();
  });

  it("rejects a receipt that does not account for every row", async () => {
    mockSupabaseClient.rpc.mockResolvedValueOnce({ data: { imported: 1, skipped: 0 }, error: null } as never);
    expect(await importData(fileOf(backup), userId)).toMatchObject({ success: false, error: expect.stringContaining("did not confirm") });
  });

  it("does not fall back on an undefined function error from inside the RPC", async () => {
    mockSupabaseClient.rpc.mockResolvedValueOnce({ data: null, error: { code: "42883" } } as never);
    expect(await importData(fileOf(backup), userId)).toMatchObject({ success: false, error: expect.stringContaining("rolled back") });
    expect(mockSupabaseClient.from).not.toHaveBeenCalled();
  });

  it.each([false, true])("leaves a lost reply unconfirmed (rejects: %s)", async (rejects) => {
    if (rejects) mockSupabaseClient.rpc.mockRejectedValueOnce(new TypeError("Network disconnected"));
    else mockSupabaseClient.rpc.mockResolvedValueOnce({ data: null, error: { code: "", message: "Failed to fetch" } } as never);
    const result = await importData(fileOf(backup), userId);
    expect(result).toMatchObject({ success: false, error: expect.stringContaining("did not confirm the restore outcome") });
    expect(result).not.toMatchObject({ error: expect.stringContaining("Nothing was imported") });
    expect(mockSupabaseClient.from).not.toHaveBeenCalled();
  });

  it("allows null only for an untitled note", async () => {
    const withUntitled = { ...backup, notes: [{ ...backup.notes[0], title: null }] };
    mockSupabaseClient.rpc.mockResolvedValueOnce({ data: { imported: 3, skipped: 0 }, error: null } as never);
    await expect(importData(fileOf(withUntitled), userId)).resolves.toMatchObject({ success: true, imported: 3 });
    expect(mockSupabaseClient.rpc).toHaveBeenCalledWith("restore_workspace_backup", {
      p_data: expect.objectContaining({ notes: [{ ...backup.notes[0], title: null, user_id: userId }] }),
    });
    await expect(importData(fileOf({ ...backup, papers: [{ id: "p1", title: null }] }), userId))
      .resolves.toMatchObject({ success: false, error: expect.stringContaining("papers[0].title") });
  });

  it("blocks invalid rows and unsupported versions before any request", async () => {
    const nullNote = await importData(fileOf({ ...backup, notes: [null], topics: [{ id: "t1" }] }), userId);
    expect(nullNote).toMatchObject({ success: false, error: expect.stringContaining("notes[0] is not a record; topics[0].name") });
    const future = await importData(fileOf({ ...backup, metadata: { appName: "ResearchQuest", version: "3.0" } }), userId);
    expect(future).toMatchObject({ success: false, error: expect.stringContaining("version 3.0") });
    expect(mockSupabaseClient.rpc).not.toHaveBeenCalled();
    expect(mockSupabaseClient.from).not.toHaveBeenCalled();
  });
});
