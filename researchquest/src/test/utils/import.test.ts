import { describe, it, expect, vi, beforeEach } from "vitest";
import { mockSupabaseClient } from "../mocks/supabase";

// Mock supabase module - MUST be before imports that use it
vi.mock("../../lib/supabase", () => ({
  supabase: mockSupabaseClient,
  isDemoMode: false,
}));

// Mock sonner
vi.mock("sonner", () => ({
  toast: {
    loading: vi.fn(),
    success: vi.fn(),
    error: vi.fn(),
  },
}));

import { importData } from "../../utils/import";
import { toast } from "sonner";

describe("importData", () => {
  const userId = "test-user-id";

  function createMockFile(content: any, name: string = "backup.json") {
    const json = JSON.stringify(content);
    const file = new File([json], name, { type: "application/json" });
    // Mock text method
    file.text = vi.fn().mockResolvedValue(json);
    return file;
  }

  const validData = {
    metadata: { appName: "ResearchQuest", version: "1.0", timestamp: "" },
    notes: [{ id: "n1", title: "Note 1" }],
    papers: [{ id: "p1", title: "Paper 1" }],
    ideas: [{ id: "i1", title: "Idea 1" }],
    topics: [{ id: "t1", name: "Topic 1" }],
    tasks: [{ id: "task1", title: "Task 1" }],
    topicNotes: [],
    topicPapers: [],
    topicIdeas: [],
  };

  const mockFile = createMockFile(validData);

  beforeEach(() => {
    vi.clearAllMocks();
    // These cases cover the sequential writer used where the restore function is not deployed.
    mockSupabaseClient.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202" } } as never);
  });

  it("rejects a checklist backup before any writes when the column is absent", async () => {
    const limit = vi.fn().mockResolvedValue({ error: { code: "42703" } });
    const eq = vi.fn().mockReturnValue({ limit });
    const select = vi.fn().mockReturnValue({ eq });
    mockSupabaseClient.from.mockReturnValueOnce({ select } as never);
    const file = createMockFile({
      ...validData,
      tasks: [{ ...validData.tasks[0], subtasks: [{ id: "s1", title: "Read", done: false }] }],
    });

    expect(await importData(file, userId)).toMatchObject({
      success: false, error: expect.stringContaining("Nothing was imported"),
    });
    expect(mockSupabaseClient.from).toHaveBeenCalledTimes(1);
    expect(mockSupabaseClient.from).toHaveBeenCalledWith("tasks");
    expect(select).toHaveBeenCalledWith("subtasks", { head: true });
    expect(eq).toHaveBeenCalledWith("user_id", userId);
    expect(limit).toHaveBeenCalledWith(0);
  });

  it.each([false, true])("restores plain tasks and notes when checklist support is %s", async (schemaAvailable) => {
    const limit = vi.fn().mockResolvedValue({ error: schemaAvailable ? null : { code: "42703" } });
    const select = vi.fn().mockReturnValue({ eq: vi.fn().mockReturnValue({ limit }) });
    const upsert = vi.fn().mockImplementation((rows: unknown[]) => Promise.resolve({ error: null, count: rows.length }));
    const builder = {
      select: vi.fn().mockImplementation(() => builder),
      in: vi.fn().mockResolvedValue({ count: 0, error: null }),
      upsert,
    };
    mockSupabaseClient.from.mockReturnValueOnce({ select } as never)
      .mockReturnValue(builder as never);
    const file = createMockFile({
      ...validData, papers: [], ideas: [], topics: [],
      tasks: [{ ...validData.tasks[0], subtasks: [] }],
    });

    expect(await importData(file, userId)).toMatchObject({
      success: true, imported: 2, skipped: 0,
    });
    expect(select).toHaveBeenCalledWith("subtasks", { head: true });
    expect(upsert).toHaveBeenCalledTimes(2);
    expect(upsert.mock.calls[1][0]).toEqual([{
      ...validData.tasks[0], user_id: userId, ...(schemaAvailable ? { subtasks: [] } : {}),
    }]);
  });

  it("should import data correctly", async () => {
    // Setup mock responses
    const upsertMock = vi.fn().mockResolvedValue({ error: null, count: 1 });

    // Build a proper mock builder chain: from(table).select("*", {...}).in("id", ids) => count, then from(table).upsert(...)
    const builder: any = { __count: 0 };
    builder.select = vi.fn().mockReturnValue(builder);
    builder.in = vi.fn().mockReturnValue(builder);
    builder.upsert = upsertMock;
    builder.then = ((onFulfilled?: (value: any) => any) => {
      return Promise.resolve({ data: null, error: null, count: builder.__count }).then(onFulfilled);
    }) as any;

    mockSupabaseClient.from.mockReturnValue(builder);

    const result = await importData(mockFile, userId);

    expect(result).toEqual({ success: true, imported: 5, skipped: 0 , tables: expect.any(Object) });
    expect(mockSupabaseClient.from).toHaveBeenCalledWith("notes");
    expect(mockSupabaseClient.from).toHaveBeenCalledWith("papers");
    expect(mockSupabaseClient.from).toHaveBeenCalledWith("ideas");
    expect(mockSupabaseClient.from).toHaveBeenCalledWith("topics");
    expect(mockSupabaseClient.from).toHaveBeenCalledWith("tasks");

    expect(upsertMock).toHaveBeenCalledTimes(5);

    expect(toast.success).toHaveBeenCalled();
  });

  it.each([false, true])("rejects promoted tasks before writes without provenance support (ideas selected: %s)", async (includeIdeas) => {
    const missingColumn = { code: "42703", message: "column tasks.source_idea_id does not exist" };
    const limit = vi.fn().mockResolvedValue({ error: missingColumn });
    const upsert = vi.fn().mockImplementation((rows: unknown[]) => Promise.resolve({ error: null, count: rows.length }));
    const builder = {
      select: vi.fn(),
      eq: vi.fn(),
      in: vi.fn(),
      upsert,
      limit,
      then: (resolve: (value: unknown) => unknown) =>
        Promise.resolve({ error: null, count: 0 }).then(resolve),
    };
    builder.select.mockImplementation((columns) => columns === "id, source_idea_id"
      ? { eq: () => ({ in: () => Promise.resolve({ error: missingColumn }) }) }
      : builder);
    builder.eq.mockReturnValue(builder);
    builder.in.mockReturnValue(builder);
    mockSupabaseClient.from.mockReturnValue(builder as never);
    const file = createMockFile({
      ...validData, papers: [], topics: [],
      ideas: includeIdeas ? validData.ideas : [],
      tasks: [{ ...validData.tasks[0], source_idea_id: "i1" }],
    });

    expect(await importData(file, userId)).toMatchObject({
      success: false, error: expect.stringContaining("Nothing was imported"),
    });
    expect(upsert).not.toHaveBeenCalled();
  });

  it("preserves only available, unclaimed idea provenance when restoring tasks", async () => {
    const upsert = vi.fn().mockImplementation((rows: unknown[]) => Promise.resolve({ error: null, count: rows.length }));
    const builder = {
      select: vi.fn(),
      in: vi.fn(),
      upsert,
      then: (resolve: (value: unknown) => unknown) =>
        Promise.resolve({ error: null, count: 0 }).then(resolve),
    };
    builder.select.mockImplementation((columns) => {
      if (columns === "id, source_idea_id") {
        return {
          eq: () => ({
            in: () => Promise.resolve({
              data: [{ id: "newer", source_idea_id: "claimed" }],
              error: null,
            }),
          }),
        };
      }
      return builder;
    });
    builder.in.mockReturnValue(builder);
    const preflight = {
      select: vi.fn().mockReturnValue({ eq: vi.fn().mockReturnValue({
        limit: vi.fn().mockResolvedValue({ error: null }),
      }) }),
    };
    mockSupabaseClient.from.mockReturnValueOnce(preflight as never)
      .mockReturnValueOnce(preflight as never).mockReturnValue(builder);
    const file = createMockFile({
      ...validData,
      notes: [], papers: [], topics: [],
      ideas: [{ id: "i1", title: "I1" }, { id: "claimed", title: "Claimed" }],
      tasks: [
        { id: "preserved", title: "T", source_idea_id: "i1", subtasks: [{ id: "check-1", title: "Check", done: false }] },
        { id: "partial", title: "T", source_idea_id: "missing" },
        { id: "conflict", title: "T", source_idea_id: "claimed" },
      ],
    });

    expect(await importData(file, userId)).toMatchObject({ success: true });
    expect(upsert).toHaveBeenLastCalledWith([
      { id: "preserved", title: "T", user_id: userId, source_idea_id: "i1", subtasks: [{ id: "check-1", title: "Check", done: false }] },
      { id: "partial", title: "T", user_id: userId, source_idea_id: null },
      { id: "conflict", title: "T", user_id: userId, source_idea_id: null },
    ], { onConflict: "id", ignoreDuplicates: true, count: "exact" });
  });

  it("should handle invalid JSON", async () => {
    const invalidFile = new File(["invalid json"], "bad.json", {
      type: "application/json",
    });
    invalidFile.text = vi.fn().mockRejectedValue(new Error("Invalid JSON")); // Or mocked to return bad json
    // But importData calls JSON.parse(await file.text()).
    // If text() returns invalid json string, JSON.parse throws.
    invalidFile.text = vi.fn().mockResolvedValue("invalid json");

    const result = await importData(invalidFile, userId);
    expect(result).toEqual({ success: false, error: "Invalid JSON file" });
    expect(toast.error).toHaveBeenCalledWith("Invalid JSON file");
  });

  it("should handle invalid metadata", async () => {
    const badMetaFile = createMockFile({
      metadata: { appName: "WrongApp", version: "1.0", timestamp: "" },
      notes: [],
      papers: [],
      ideas: [],
      topics: [],
      tasks: [],
    });

    const result = await importData(badMetaFile, userId);
    expect(result).toEqual({
      success: false,
      error: "Invalid backup file: Not a ResearchQuest backup",
    });
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringContaining("Invalid backup file"),
    );
  });

  it("rejects backup missing required notes array", async () => {
    const file = createMockFile({
      metadata: { appName: "ResearchQuest", version: "1.0", timestamp: "" },
      papers: [],
      ideas: [],
      topics: [],
      tasks: [],
    });

    const result = await importData(file, userId);
    expect(result).toEqual({
      success: false,
      error: "Missing required field: notes",
    });
    expect(mockSupabaseClient.from).not.toHaveBeenCalled();
  });

  it("should handle supabase error", async () => {
    const upsertMock = vi
      .fn()
      .mockResolvedValue({ error: { message: "DB Error" } });

    const builder: any = { __count: 0 };
    builder.select = vi.fn().mockReturnValue(builder);
    builder.in = vi.fn().mockReturnValue(builder);
    builder.upsert = upsertMock;
    builder.then = ((onFulfilled?: (value: any) => any) => {
      return Promise.resolve({ data: null, error: null, count: builder.__count }).then(onFulfilled);
    }) as any;

    mockSupabaseClient.from.mockReturnValue(builder);

    const result = await importData(mockFile, userId);

    expect(result).toEqual({
      success: false,
      error: "Failed to import data. Please check the file and try again.",
    });
    expect(toast.error.mock.calls[0][0]).toContain("Failed to import data");
  });

  it("should report skipped rows when duplicates exist", async () => {
    const upsertMock = vi.fn().mockResolvedValue({ error: null, count: 0 });

    // Simulate a stale preview: no matching row was visible before each write.
    const builder: any = { __count: 0 };
    builder.select = vi.fn().mockReturnValue(builder);
    builder.in = vi.fn().mockReturnValue(builder);
    builder.upsert = upsertMock;
    builder.then = ((onFulfilled?: (value: any) => any) => {
      return Promise.resolve({ data: null, error: null, count: builder.__count }).then(onFulfilled);
    }) as any;

    mockSupabaseClient.from.mockReturnValue(builder);

    const result = await importData(mockFile, userId);

    // Each table had exactly 1 row, and all 1 already existed => 0 imported, 5 skipped
    expect(result).toEqual({ success: true, imported: 0, skipped: 5 , tables: expect.any(Object) });
    expect(upsertMock).toHaveBeenCalledTimes(5);
    expect(builder.select).not.toHaveBeenCalled();
    expect(upsertMock).toHaveBeenCalledWith(expect.any(Array), {
      onConflict: "id", ignoreDuplicates: true, count: "exact",
    });
  });
  it("does not report success if the write returned no durable count", async () => {
    const upsert = vi.fn().mockResolvedValue({ error: null, count: null });
    mockSupabaseClient.from.mockReturnValue({ upsert } as never);

    await expect(importData(mockFile, userId)).resolves.toMatchObject({
      success: false, error: expect.stringContaining("did not confirm"),
    });
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(toast.success).not.toHaveBeenCalled();
  });

});
