import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { useDataSync } from "../../hooks/useDataSync";
import { useAppStore } from "../../store/appStore";
import { mockPaper, mockSupabaseClient } from "../mocks/supabase";
import { cacheKeyForList, clearListCache, writeListCache } from "../../lib/idbCache";
import type { Note } from "../../types/database";

function queryResult<T>(result: { data: T[] | null; error: { message: string } | null }) {
  const builder: any = {};
  builder.select = vi.fn().mockReturnValue(builder);
  builder.eq = vi.fn().mockReturnValue(builder);
  builder.gte = vi.fn().mockReturnValue(builder);
  builder.order = vi.fn().mockReturnValue(builder);
  builder.maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
  builder.then = (onFulfilled?: (value: typeof result) => unknown) =>
    Promise.resolve(result).then(onFulfilled);
  return builder;
}

const cachedNote: Note = {
  id: "cached-note",
  user_id: "user-1",
  title: "Cached note",
  markdown_body: "body",
  tags: [],
  linked_entity_ids: [],
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-02T00:00:00Z",
};

describe("useDataSync sync errors", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await clearListCache();
    useAppStore.setState({
      notes: [],
      papers: [],
      ideas: [],
      notesLoading: false,
      papersLoading: false,
      ideasLoading: false,
      dataSyncErrors: {
        notes: null,
        papers: null,
        ideas: null,
      },
    });
  });

  test("stores fetch failures for notes, papers, and ideas", async () => {
    mockSupabaseClient.from.mockImplementation((table: string) =>
      queryResult({
        data: null,
        error: { message: `${table} unavailable` },
      }),
    );

    renderHook(() => useDataSync("user-1"));

    await waitFor(() => {
      expect(useAppStore.getState().dataSyncErrors).toEqual({
        notes: {
          message: "notes unavailable",
          resource: "notes",
        },
        papers: {
          message: "papers unavailable",
          resource: "papers",
        },
        ideas: {
          message: "ideas unavailable",
          resource: "ideas",
        },
      });
    });

    expect(useAppStore.getState().notesLoading).toBe(false);
    expect(useAppStore.getState().papersLoading).toBe(false);
    expect(useAppStore.getState().ideasLoading).toBe(false);
  });

  test("clears stale sync errors after successful fetches", async () => {
    useAppStore.getState().setDataSyncError("notes", "Previous notes failure");
    useAppStore.getState().setDataSyncError("papers", "Previous papers failure");
    useAppStore.getState().setDataSyncError("ideas", "Previous ideas failure");

    mockSupabaseClient.from.mockImplementation(() =>
      queryResult({
        data: [],
        error: null,
      }),
    );

    renderHook(() => useDataSync("user-1"));

    await waitFor(() => {
      expect(useAppStore.getState().dataSyncErrors).toEqual({
        notes: null,
        papers: null,
        ideas: null,
      });
    });
  });

  test("retryDataSync clears the error and refetches the resource", async () => {
    const recoveredNote = {
      id: "note-1",
      user_id: "user-1",
      title: "Recovered",
      markdown_body: "body",
      tags: [],
      linked_entity_ids: [],
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-02T00:00:00Z",
    };

    // First fetch fails for all resources
    mockSupabaseClient.from.mockImplementation((table: string) =>
      queryResult({
        data: null,
        error: { message: `${table} unavailable` },
      }),
    );

    renderHook(() => useDataSync("user-1"));

    await waitFor(() => {
      expect(useAppStore.getState().dataSyncErrors.notes).not.toBeNull();
    });

    // Backend recovers; the retry signal must issue a fresh notes fetch
    mockSupabaseClient.from.mockImplementation((table: string) =>
      queryResult({
        data: table === "notes" ? [recoveredNote] : [],
        error: null,
      }),
    );

    act(() => {
      useAppStore.getState().retryDataSync("notes");
    });

    await waitFor(() => {
      expect(useAppStore.getState().notes).toEqual([recoveredNote]);
    });
    expect(useAppStore.getState().dataSyncErrors.notes).toBeNull();
  });

  test.each(["retry", "account change"])("ignores a late read after a %s", async (reason) => {
    let finishRead!: (value: { data: Note[]; error: null }) => void;
    const pendingRead = new Promise<{ data: Note[]; error: null }>((resolve) => {
      finishRead = resolve;
    });
    const pendingQuery = queryResult<Note>({ data: null, error: null });
    pendingQuery.then = pendingRead.then.bind(pendingRead);
    const userId = reason === "retry" ? "user-1" : "user-2";
    const freshNote = { ...cachedNote, id: "fresh-note", user_id: userId };
    let reads = 0;
    mockSupabaseClient.from.mockImplementation((table: string) => {
      if (table !== "notes") return queryResult({ data: [], error: null });
      if (++reads === 1) return pendingQuery;
      return queryResult({ data: [freshNote], error: null });
    });

    const { rerender } = renderHook(({ id }) => useDataSync(id), {
      initialProps: { id: "user-1" },
    });
    await waitFor(() => expect(reads).toBe(1));
    if (reason === "retry") act(() => useAppStore.getState().retryDataSync("notes"));
    else rerender({ id: userId });
    await waitFor(() => expect(useAppStore.getState().notes).toEqual([freshNote]));

    await act(async () => finishRead({ data: [cachedNote], error: null }));
    expect(useAppStore.getState().notes).toEqual([freshNote]);
    expect(useAppStore.getState().notesLoading).toBe(false);
  });

  test("retry does not restore a cached note that has since been removed", async () => {
    await writeListCache(cacheKeyForList("notes", "user-1"), [cachedNote]);
    mockSupabaseClient.from.mockImplementation((table: string) =>
      queryResult({ data: null, error: { message: `${table} unavailable` } }),
    );
    renderHook(() => useDataSync("user-1"));
    await waitFor(() => expect(useAppStore.getState().notes).toEqual([cachedNote]));
    act(() => {
      useAppStore.getState().setNotes([]);
      useAppStore.getState().retryDataSync("notes");
    });
    await waitFor(() => expect(useAppStore.getState().dataSyncErrors.notes).not.toBeNull());
    expect(useAppStore.getState().notes).toEqual([]);
  });

  test("updates the saved note without replacing the open draft and keeps paper selection in sync", async () => {
    mockSupabaseClient.from.mockImplementation((table: string) =>
      queryResult({
        data: table === "notes" ? [cachedNote] : table === "papers" ? [mockPaper] : [],
        error: null,
      }),
    );
    renderHook(() => useDataSync("user-1"));
    await waitFor(() => expect(useAppStore.getState().notes).toEqual([cachedNote]));

    const editedNote = { ...cachedNote, markdown_body: "Unsaved draft" };
    act(() => {
      useAppStore.getState().setSelectedNote(editedNote);
      useAppStore.getState().setSelectedPaper(mockPaper);
    });

    const notify = (table: string, payload: unknown) => {
      const index = mockSupabaseClient.channel.mock.calls.findIndex(([name]) =>
        name === `${table}_realtime_sync_user-1`);
      const handler = mockSupabaseClient.channel.mock.results[index]?.value.on.mock.calls[0]?.[2];
      if (!handler) throw new Error(`Missing realtime handler for ${table}`);
      act(() => handler(payload));
    };
    const updatedNote = { ...cachedNote, title: "Updated elsewhere" };
    const updatedPaper = { ...mockPaper, title: "Updated paper" };
    notify("notes", { eventType: "UPDATE", new: updatedNote });
    notify("papers", { eventType: "UPDATE", new: updatedPaper });
    expect(useAppStore.getState().notes).toEqual([updatedNote]);
    expect(useAppStore.getState().selectedNote).toBe(editedNote);
    expect(useAppStore.getState().selectedPaper).toEqual(updatedPaper);

    notify("papers", { eventType: "DELETE", old: { id: mockPaper.id } });
    expect(useAppStore.getState().selectedPaper).toBeNull();
  });
});
