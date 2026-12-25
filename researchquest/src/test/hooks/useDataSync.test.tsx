import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { useDataSync } from "../../hooks/useDataSync";
import { useAppStore } from "../../store/appStore";
import { mockIdea, mockPaper, mockSupabaseClient } from "../mocks/supabase";
import { DELETION_STORAGE_PREFIX, cacheKeyForList, clearListCache, forgetDeletedAccountCache, writeListCache } from "../../lib/idbCache";
import { useLibraryPagingStore } from "../../store/libraryPagingStore";
import { useActivityStore } from "../../store/activityStore";
import { ActivityHeatmap } from "../../components/dashboard/ActivityHeatmap";
import type { Note } from "../../types/database";

function queryResult<T>(result: { data: T[] | null; error: { message: string } | null }) {
  const builder: any = {};
  builder.select = vi.fn().mockReturnValue(builder);
  builder.eq = vi.fn().mockReturnValue(builder);
  builder.gte = vi.fn().mockReturnValue(builder);
  builder.lte = vi.fn().mockReturnValue(builder);
  builder.range = vi.fn().mockReturnValue(builder);
  builder.or = vi.fn().mockReturnValue(builder);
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
      selectedNote: null,
      selectedPaper: null,
      selectedIdea: null,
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
      expect(useAppStore.getState().dataSyncErrors).toMatchObject({
        notes: {
          message: "Failed to load notes.",
          resource: "notes",
          kind: "unknown",
        },
        papers: {
          message: "Failed to load papers.",
          resource: "papers",
          kind: "unknown",
        },
        ideas: {
          message: "Failed to load ideas.",
          resource: "ideas",
          kind: "unknown",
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

  test("reads notes directly so archived_at survives a gateway that omits it (#1135)", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://example.supabase.co");
    const gatewayFetch = vi.fn(async () => new Response(JSON.stringify({ data: [{ ...cachedNote, id: "from-gateway" }] }), { status: 200 }));
    vi.stubGlobal("fetch", gatewayFetch);
    const archived = { ...cachedNote, id: "archived-note", archived_at: "2026-02-01T00:00:00Z" };
    mockSupabaseClient.from.mockImplementation((table: string) =>
      queryResult({ data: table === "notes" ? [archived] : [], error: null }),
    );
    try {
      renderHook(() => useDataSync("user-1"));
      await waitFor(() => {
        expect(useAppStore.getState().notes.map((note) => note.id)).toEqual(["archived-note"]);
      });
      expect(useAppStore.getState().notes[0]?.archived_at).toBe("2026-02-01T00:00:00Z");
      const gatewayUrls = (gatewayFetch.mock.calls as unknown as [string][]).map(([url]) => url);
      expect(gatewayUrls.some((url) => url.includes("/notes"))).toBe(false);
    } finally {
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    }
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

  test("forgetting an active account clears its library state and ignores a pending refresh", async () => {
    const owner = "forgotten-library-owner";
    const existing = { ...cachedNote, user_id: owner };
    await writeListCache(cacheKeyForList("notes", owner), [existing]);

    let finishRead!: (value: { data: Note[]; error: null }) => void;
    const pendingRead = new Promise<{ data: Note[]; error: null }>((resolve) => {
      finishRead = resolve;
    });
    const pendingQuery = queryResult<Note>({ data: null, error: null });
    pendingQuery.then = pendingRead.then.bind(pendingRead);
    mockSupabaseClient.from.mockImplementation((table: string) =>
      table === "notes" ? pendingQuery : queryResult({ data: [], error: null }),
    );

    renderHook(() => useDataSync(owner));
    await waitFor(() => expect(useAppStore.getState().notes).toEqual([existing]));
    await waitFor(() => expect(mockSupabaseClient.from).toHaveBeenCalledWith("notes"));
    act(() => useAppStore.getState().setSelectedNote(existing));

    await act(async () => { await forgetDeletedAccountCache(owner); });
    expect(useAppStore.getState().selectedNote).toBeNull();
    expect(useAppStore.getState().notes).toEqual([]);

    await act(async () => finishRead({ data: [existing], error: null }));
    expect(useAppStore.getState().notes).toEqual([]);
    expect(useAppStore.getState().notesLoading).toBe(false);
  });

  test("forgetting another account leaves the current library alone", async () => {
    mockSupabaseClient.from.mockImplementation((table: string) =>
      queryResult({ data: table === "notes" ? [cachedNote] : [], error: null }),
    );
    renderHook(() => useDataSync("user-1"));
    await waitFor(() => expect(useAppStore.getState().notes).toEqual([cachedNote]));

    await act(async () => { await forgetDeletedAccountCache("different-library-owner"); });
    expect(useAppStore.getState().notes).toEqual([cachedNote]);
  });

  test("a sibling storage signal clears an idle deleted library but not another owner", async () => {
    const owner = "idle-storage-deletion-fixture";
    const note = { ...cachedNote, user_id: owner };
    mockSupabaseClient.from.mockImplementation((table: string) =>
      queryResult({ data: table === "notes" ? [note] : [], error: null }),
    );
    renderHook(() => useDataSync(owner));
    await waitFor(() => expect(useAppStore.getState().notes).toEqual([note]));
    act(() => useAppStore.getState().setSelectedNote(note));

    const markerKey = async (id: string) => {
      const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(id)));
      return DELETION_STORAGE_PREFIX + Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    };
    const notify = (key: string) => {
      localStorage.setItem(key, "1");
      window.dispatchEvent(new StorageEvent("storage", { key, newValue: "1" }));
    };
    const unrelated = await markerKey("unrelated-idle-owner");
    const target = await markerKey(owner);
    try {
      await act(async () => notify(unrelated));
      expect(useAppStore.getState().notes).toEqual([note]);
      await act(async () => notify(target));
      await waitFor(() => expect(useAppStore.getState().notes).toEqual([]));
      expect(useAppStore.getState().selectedNote).toBeNull();
    } finally {
      localStorage.removeItem(unrelated);
      localStorage.removeItem(target);
    }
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
    const ownPaper = { ...mockPaper, user_id: "user-1" };
    mockSupabaseClient.from.mockImplementation((table: string) =>
      queryResult({
        data: table === "notes" ? [cachedNote] : table === "papers" ? [ownPaper] : [],
        error: null,
      }),
    );
    renderHook(() => useDataSync("user-1"));
    await waitFor(() => expect(useAppStore.getState().notes).toEqual([cachedNote]));

    const editedNote = { ...cachedNote, markdown_body: "Unsaved draft" };
    act(() => {
      useAppStore.getState().setSelectedNote(editedNote);
      useAppStore.getState().setSelectedPaper(ownPaper);
    });

    const notify = (table: string, payload: unknown) => {
      const index = mockSupabaseClient.channel.mock.calls.findIndex(([name]) =>
        name === `${table}_realtime_sync_user-1`);
      const handler = mockSupabaseClient.channel.mock.results[index]?.value.on.mock.calls[0]?.[2];
      if (!handler) throw new Error(`Missing realtime handler for ${table}`);
      act(() => handler(payload));
    };
    const updatedNote = { ...cachedNote, title: "Updated elsewhere" };
    const updatedPaper = { ...ownPaper, title: "Updated paper" };
    notify("notes", { eventType: "UPDATE", new: updatedNote });
    notify("papers", { eventType: "UPDATE", new: updatedPaper });
    expect(useAppStore.getState().notes).toEqual([updatedNote]);
    expect(useAppStore.getState().selectedNote).toBe(editedNote);
    expect(useAppStore.getState().selectedPaper).toEqual(updatedPaper);

    notify("papers", { eventType: "DELETE", old: { id: ownPaper.id } });
    expect(useAppStore.getState().selectedPaper).toBeNull();
  });
});

const firstPage = Array.from({ length: 100 }, (_, i) => ({
  ...cachedNote, id: `page-${String(i + 1).padStart(3, "0")}`,
}));
const older = { ...cachedNote, id: "page-101" };
const linked = { ...cachedNote, id: "page-102" };
const control = () => useLibraryPagingStore.getState().pages.notes;

test("retries an older page, then follows a moved first-page boundary without losing a draft", async () => {
  const results = [
    { data: firstPage, error: null },
    { data: null, error: { message: "Older page unavailable" } },
    { data: [older, linked], error: null },
    { data: [{ ...cachedNote, id: "page-000" }, ...firstPage.slice(0, 99)], error: null },
    { data: [firstPage[99], older, linked], error: null },
  ];
  const queries = results.map(result => queryResult<Note>(result));
  let calls = 0;
  mockSupabaseClient.from.mockImplementation((table: string) =>
    table === "notes" ? queries[calls++] : queryResult({ data: [], error: null }));
  renderHook(() => useDataSync("user-1"));
  await waitFor(() => expect(control()).toBeDefined());
  expect(calls).toBe(1);
  expect(queries[0].range).toHaveBeenCalledWith(0, 99);
  const draft = { ...linked, markdown_body: "Unsaved draft" };
  act(() => {
    useAppStore.getState().setNotes([...firstPage, linked]);
    useAppStore.getState().setSelectedNote(draft);
  });
  await act(() => control()!.loadOlder());
  expect(control()?.error).toBe("Couldn't load older notes.");
  await act(() => control()!.loadOlder());
  expect(control()?.done).toBe(true);
  expect(useAppStore.getState().notes).toEqual([...firstPage, older, linked]);
  for (const query of queries.slice(1, 3)) {
    expect(query.or).toHaveBeenCalledWith(expect.stringContaining('id.gt."page-100"'));
  }
  act(() => useAppStore.getState().retryDataSync("notes"));
  await waitFor(() => expect(control()?.done).toBe(false));
  expect(calls).toBe(4);
  expect(useAppStore.getState().notes).toHaveLength(103);
  await act(() => control()!.loadOlder());
  expect(queries[4].or).toHaveBeenCalledWith(expect.stringContaining('id.gt."page-099"'));
  expect(useAppStore.getState().notes.map(row => row.id)).toEqual(["page-000", ...firstPage.map(row => row.id), older.id, linked.id]);
  expect(useAppStore.getState().selectedNote).toBe(draft);
  expect(calls).toBe(5);
});

test.each(["delete", "local delete", "account change"])("discards stale older rows after a %s", async reason => {
  vi.clearAllMocks();
  let release!: (value: { data: Note[]; error: null }) => void;
  const pending = new Promise<{ data: Note[]; error: null }>(resolve => { release = resolve; });
  const pendingQuery = queryResult<Note>({ data: [], error: null });
  pendingQuery.then = pending.then.bind(pending);
  const foreign = { ...cachedNote, user_id: "user-2", id: "new-owner-note" };
  const notes = vi.fn()
    .mockReturnValueOnce(queryResult({ data: firstPage, error: null }))
    .mockReturnValueOnce(pendingQuery)
    .mockReturnValueOnce(queryResult({ data: [foreign], error: null }));
  mockSupabaseClient.from.mockImplementation((table: string) =>
    table === "notes" ? notes() : queryResult({ data: [], error: null }));
  const { rerender } = renderHook(({ id }) => useDataSync(id), { initialProps: { id: "user-1" } });
  await waitFor(() => expect(control()).toBeDefined());
  act(() => useAppStore.getState().setNotes([...firstPage, older]));
  let reading!: Promise<void>;
  act(() => { reading = control()!.loadOlder(); });
  if (reason === "account change") {
    rerender({ id: "user-2" });
  } else if (reason === "local delete") {
    act(() => useAppStore.getState().setNotes(firstPage));
  } else {
    const channel = mockSupabaseClient.channel.mock.calls.findIndex(([name]) => name === "notes_realtime_sync_user-1");
    const notify = mockSupabaseClient.channel.mock.results[channel].value.on.mock.calls[0][2];
    act(() => notify({ eventType: "DELETE", old: { id: older.id } }));
  }
  await waitFor(() => expect(useAppStore.getState().notesLoading).toBe(false));
  await act(async () => { release({ data: [older, linked], error: null }); await reading; });
  expect(useAppStore.getState().notes).toEqual(reason === "account change" ? [foreign] : [...firstPage, linked]);
  expect(notes).toHaveBeenCalledTimes(reason === "account change" ? 3 : 2);
});

test("forgetting an account removes the Load Older control and discards its pending page", async () => {
  vi.clearAllMocks();
  const owner = "forgotten-paged-library-owner";
  let release!: (value: { data: Note[]; error: null }) => void;
  const pending = new Promise<{ data: Note[]; error: null }>(resolve => { release = resolve; });
  const pendingQuery = queryResult<Note>({ data: [], error: null });
  pendingQuery.then = pending.then.bind(pending);
  const notes = vi.fn()
    .mockReturnValueOnce(queryResult({
      data: firstPage.map(row => ({ ...row, user_id: owner })), error: null,
    }))
    .mockReturnValueOnce(pendingQuery);
  mockSupabaseClient.from.mockImplementation((table: string) =>
    table === "notes" ? notes() : queryResult({ data: [], error: null }));
  renderHook(() => useDataSync(owner));
  await waitFor(() => expect(control()).toBeDefined());
  let reading!: Promise<void>;
  act(() => { reading = control()!.loadOlder(); });
  await waitFor(() => expect(notes).toHaveBeenCalledTimes(2));

  await act(async () => { await forgetDeletedAccountCache(owner); });
  expect(control()).toBeUndefined();
  await act(async () => {
    release({ data: [{ ...older, user_id: owner }], error: null });
    await reading;
  });
  expect(useAppStore.getState().notes).toEqual([]);
  expect(control()).toBeUndefined();
});

test("admits an unseen Idea promoted above the raw page boundary", async () => {
  vi.clearAllMocks();
  const rows = Array.from({ length: 102 }, (_, i) => ({
    ...mockIdea, user_id: "user-1", id: `idea-${String(i + 1).padStart(3, "0")}`,
  }));
  const below = { ...rows[100], title: "Still older" };
  const promoted = { ...rows[101], updated_at: "2026-01-01T00:00:00Z" };
  const olderQuery = queryResult({ data: [below], error: null });
  const ideas = vi.fn()
    .mockReturnValueOnce(queryResult({ data: rows.slice(0, 100), error: null }))
    .mockReturnValueOnce(olderQuery);
  mockSupabaseClient.from.mockImplementation((table: string) =>
    table === "ideas" ? ideas() : queryResult({ data: [], error: null }));
  renderHook(() => useDataSync("user-1"));
  const page = () => useLibraryPagingStore.getState().pages.ideas;
  await waitFor(() => expect(page()).toBeDefined());
  const state = useAppStore.getState;
  const selected = state().ideas[0];
  act(() => state().setSelectedIdea(selected));
  const channel = mockSupabaseClient.channel.mock.calls.findIndex(([name]) => name === "ideas_realtime_sync_user-1");
  const notify = mockSupabaseClient.channel.mock.results[channel].value.on.mock.calls[0][2];
  act(() => {
    notify({ eventType: "UPDATE", new: below });
    notify({ eventType: "UPDATE", new: { ...promoted, id: "foreign", user_id: "user-2" } });
    notify({ eventType: "UPDATE", new: promoted });
  });
  expect(state().ideas).toEqual([promoted, ...rows.slice(0, 100)]);
  expect(ideas).toHaveBeenCalledTimes(1);
  await act(() => page()!.loadOlder());
  expect(olderQuery.or).toHaveBeenCalledWith(expect.stringContaining('id.gt."idea-100"'));
  expect(state().ideas).toEqual([promoted, ...rows.slice(0, 100), below]);
  expect(state().selectedIdea).toBe(selected);
  expect(page()?.done).toBe(true);
  expect(ideas).toHaveBeenCalledTimes(2);
});

async function finishStaleIdeaRetry(outcome: "finish" | "switch account", newerSnapshot = false) {
  vi.clearAllMocks();
  const rows = Array.from({ length: 102 }, (_, i) => ({
    ...mockIdea, user_id: "user-1", id: `idea-${String(i + 1).padStart(3, "0")}`,
  }));
  const promoted = { ...rows[101], updated_at: "2026-01-01T00:00:00Z" };
  const selected = { ...rows[0], updated_at: "2025-01-01T00:00:00Z", title: "Earlier realtime revision" };
  const deleted = rows[10];
  // This event crosses the original boundary but falls below the retry's raw boundary.
  const below = { ...rows[100], updated_at: "2024-01-02T00:00:00Z" };
  const snapshot = rows.slice(0, 100).map(row => ({ ...row, updated_at: "2024-01-03T00:00:00Z" }));
  if (newerSnapshot) snapshot[0] = { ...rows[0], updated_at: "2025-02-01T00:00:00Z", title: "Later database revision" };
  const other = { ...rows[0], user_id: "user-2", title: "Other account" };
  let release!: (result: { data: typeof snapshot; error: null }) => void;
  const pending = new Promise<{ data: typeof snapshot; error: null }>(resolve => { release = resolve; });
  const retry = queryResult({ data: snapshot, error: null });
  retry.then = pending.then.bind(pending);
  const history = queryResult({ data: [below], error: null });
  const reads = vi.fn()
    .mockReturnValueOnce(queryResult({ data: rows.slice(0, 100), error: null }))
    .mockReturnValueOnce(retry)
    .mockReturnValueOnce(outcome === "finish" ? history : queryResult({ data: [other], error: null }));
  mockSupabaseClient.from.mockImplementation((table: string) =>
    table === "ideas" ? reads() : queryResult({ data: [], error: null }));
  const { rerender } = renderHook(({ id }) => useDataSync(id), { initialProps: { id: "user-1" } });
  const page = () => useLibraryPagingStore.getState().pages.ideas;
  const state = useAppStore.getState;
  await waitFor(() => expect(page()).toBeDefined());
  act(() => {
    state().setSelectedIdea(state().ideas[0]);
    state().retryDataSync("ideas");
  });
  await waitFor(() => expect(reads).toHaveBeenCalledTimes(2));
  const index = mockSupabaseClient.channel.mock.calls.findIndex(([name]) => name === "ideas_realtime_sync_user-1");
  const notify = mockSupabaseClient.channel.mock.results[index].value.on.mock.calls[0][2];
  act(() => {
    for (const row of [promoted, below, selected, { ...selected, updated_at: "2024-12-31T00:00:00Z", title: "Delayed event" }, deleted]) {
      notify({ eventType: "UPDATE", new: row });
    }
    notify({ eventType: "DELETE", old: { id: deleted.id } });
  });
  expect(state().ideas).toContainEqual(promoted);
  expect(state().ideas).toContainEqual(below);
  if (outcome === "switch account") rerender({ id: "user-2" });
  await act(async () => { release({ data: snapshot, error: null }); await pending; });
  await waitFor(() => expect(state().ideasLoading).toBe(false));
  return { state, reads, other, promoted, below, deleted, selected, page, history, snapshot, notify };
}

test("an account switch discards the stale Ideas retry and its realtime events", async () => {
  const { state, reads, other } = await finishStaleIdeaRetry("switch account");
  expect(state().ideas).toEqual([other]);
  expect(state().selectedIdea).toBeNull();
  expect(reads).toHaveBeenCalledTimes(3);
});

test("reconciles Ideas events during a stale first-page retry", async () => {
  const { state, reads, promoted, below, deleted, selected, page, history } = await finishStaleIdeaRetry("finish");
  expect(state().ideas).toContainEqual(promoted);
  expect(state().ideas).not.toContainEqual(below);
  expect(state().ideas.some(row => row.id === deleted.id)).toBe(false);
  expect(state().selectedIdea).toEqual(selected);
  expect(reads).toHaveBeenCalledTimes(2);
  await act(() => page()!.loadOlder());
  expect(history.or).toHaveBeenCalledWith(expect.stringContaining('and(updated_at.eq."2024-01-03T00:00:00Z",id.gt."idea-100")'));
  expect(state().ideas).toHaveLength(101);
  expect(state().ideas).toContainEqual(below);
  expect(state().ideas[0]).toEqual(promoted);
  expect(page()?.done).toBe(true);
  expect(reads).toHaveBeenCalledTimes(3);
});


test("keeps a newer snapshot revision in both the Ideas list and selection", async () => {
  const { state, reads, snapshot } = await finishStaleIdeaRetry("finish", true);
  expect(state().ideas.find(row => row.id === "idea-001")).toEqual(snapshot[0]);
  expect(state().selectedIdea).toEqual(snapshot[0]);
  expect(reads).toHaveBeenCalledTimes(2);
});

test("ignores stale Ideas updates after the retry settles and accepts a newer update", async () => {
  const { state, reads, snapshot, selected: january, notify } = await finishStaleIdeaRetry("finish", true);
  const february = snapshot[0];
  const currentRow = () => state().ideas.find(row => row.id === february.id);
  const update = (row: typeof february) => act(() => notify({ eventType: "UPDATE", new: row }));

  update(january);
  expect(currentRow()).toEqual(february);
  expect(state().selectedIdea).toEqual(february);

  // A detail read can be ahead of its list row.
  const detail = { ...february, updated_at: "2025-02-20T00:00:00Z" };
  act(() => state().setSelectedIdea(detail));
  update({ ...february, updated_at: "2025-02-10T00:00:00Z" });
  expect(currentRow()).toEqual(february);
  expect(state().selectedIdea).toEqual(detail);

  const march = { ...february, updated_at: "2025-03-01T00:00:00Z", title: "March revision" };
  update(march);
  expect(currentRow()).toEqual(march);
  expect(state().selectedIdea).toEqual(march);
  expect(reads).toHaveBeenCalledTimes(2);
});

test("shares one indexed 84-day daily-log read and ignores a late previous owner", async () => {
  const now = new Date();
  const first = new Date(now);
  first.setDate(first.getDate() - 83);
  const key = (day: Date) =>
    `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
  type DailyResult = { data: { date: string; xp_earned: number }[]; error: null };
  let resolveOld!: (result: DailyResult) => void;
  const old = queryResult({ data: [], error: null });
  old.then = (fn: (result: DailyResult) => unknown) =>
    new Promise<DailyResult>((resolve) => { resolveOld = resolve; }).then(fn);
  const next = queryResult({ data: [{ date: key(now), xp_earned: 54 }], error: null });
  const activityReads = vi.fn().mockReturnValueOnce(old).mockReturnValue(next);
  mockSupabaseClient.from.mockImplementation((table: string) =>
    table === "daily_logs" ? activityReads() : queryResult({ data: [], error: null }),
  );
  const { rerender } = renderHook(({ id }) => useDataSync(id), { initialProps: { id: "one" } });
  await waitFor(() => expect(resolveOld).toBeTypeOf("function"));
  rerender({ id: "two" });
  await waitFor(() => expect(useAppStore.getState().xpToday).toBe(54));
  expect(activityReads).toHaveBeenCalledTimes(2);
  expect(old.eq).toHaveBeenCalledWith("user_id", "one");
  expect(next.eq).toHaveBeenCalledWith("user_id", "two");
  expect(next.gte).toHaveBeenCalledWith("date", key(first));
  expect(next.lte).toHaveBeenCalledWith("date", key(now));
  expect(next.select).toHaveBeenCalledWith("date,xp_earned");
  await act(async () => resolveOld({ data: [{ date: key(now), xp_earned: 99 }], error: null }));
  expect(useAppStore.getState().xpToday).toBe(54);
  expect(useActivityStore.getState().snapshot).toMatchObject({ owner: "two", status: "ready" });
});

test("deleting an owner clears activity and ignores a pending daily-log response", async () => {
  const owner = "pending-activity-deleted-owner";
  type Result = { data: { date: string; xp_earned: number }[]; error: null };
  let resolveActivity!: (result: Result) => void;
  const activity = queryResult({ data: [], error: null });
  activity.then = (fn: (result: Result) => unknown) =>
    new Promise<Result>((resolve) => { resolveActivity = resolve; }).then(fn);
  const reads = vi.fn().mockReturnValue(activity);
  mockSupabaseClient.from.mockImplementation((table: string) =>
    table === "daily_logs" ? reads() : queryResult({ data: [], error: null }),
  );
  renderHook(() => useDataSync(owner));

  await waitFor(() => expect(resolveActivity).toBeTypeOf("function"));
  const snapshot = useActivityStore.getState().snapshot;
  expect(snapshot).toMatchObject({ owner, status: "loading" });
  const date = snapshot!.date;
  const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  await act(async () => { await forgetDeletedAccountCache(owner); });
  await act(async () => resolveActivity({ data: [{ date: key, xp_earned: 99 }], error: null }));
  act(() => window.dispatchEvent(new Event("focus")));
  expect(reads).toHaveBeenCalledTimes(1);
  expect(useAppStore.getState().xpToday).toBe(0);
  expect(useActivityStore.getState().snapshot).toBeNull();
});

test.each(["focus", "visibilitychange"] as const)("keeps the same-owner heatmap and focused date mounted during a held midnight read and %s retry", async (retryEvent) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 2, 29, 23, 59));
  const logs = [{ date: "2026-03-22", xp_earned: 80 }, { date: "2026-03-29", xp_earned: 30 }];
  type Result = { data: typeof logs | null; error: { message: string } | null };
  let release!: (value: Result) => void;
  let retryRelease!: (value: Result) => void;
  const pending = queryResult({ data: [], error: null });
  pending.then = (fn: (result: Result) => unknown) =>
    new Promise<Result>((resolve) => { release = resolve; }).then(fn);
  const retry = queryResult({ data: [], error: null });
  retry.then = (fn: (result: Result) => unknown) =>
    new Promise<Result>((resolve) => { retryRelease = resolve; }).then(fn);
  const activityReads = vi.fn().mockReturnValueOnce(queryResult({ data: logs, error: null }))
    .mockReturnValueOnce(pending).mockReturnValueOnce(retry);
  mockSupabaseClient.from.mockImplementation((table: string) =>
    table === "daily_logs" ? activityReads() : queryResult({ data: [], error: null }),
  );
  function Workspace() {
    useDataSync("heatmap-rollover");
    return <ActivityHeatmap owner="heatmap-rollover" />;
  }
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  try {
    const { unmount } = render(<Workspace />);
    const selected = await screen.findByRole("button", { name: /80 XP/ });
    act(() => selected.focus());
    expect(useAppStore.getState().xpToday).toBe(30);
    act(() => {
      vi.setSystemTime(new Date(2026, 2, 30, 0, 1));
      window.dispatchEvent(new Event("focus"));
    });
    await waitFor(() => expect(release).toBeTypeOf("function"));
    expect(useAppStore.getState().xpToday).toBe(0);
    expect(useActivityStore.getState().snapshot).toMatchObject({
      owner: "heatmap-rollover", status: "ready", refreshing: true, logs,
    });
    expect(screen.getByRole("status")).toHaveTextContent("Refreshing activity history");
    expect(screen.getAllByRole("button")).toHaveLength(84);
    expect(selected).toHaveFocus();
    expect(selected).toHaveAttribute("tabindex", "0");

    await act(async () => release({ data: null, error: { message: "unavailable" } }));
    expect(screen.getByRole("status")).toHaveTextContent("Could not refresh");
    expect(selected).toHaveFocus();
    expect(useAppStore.getState().xpToday).toBe(0);
    act(() => {
      visibility.mockReturnValue("hidden");
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(activityReads).toHaveBeenCalledTimes(2);
    act(() => {
      visibility.mockReturnValue("visible");
      if (retryEvent === "focus") window.dispatchEvent(new Event("focus"));
      else document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(() => expect(retryRelease).toBeTypeOf("function"));
    act(() => {
      window.dispatchEvent(new Event("focus"));
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(activityReads).toHaveBeenCalledTimes(3);
    expect(screen.getByRole("status")).toHaveTextContent("Refreshing activity history");
    expect(selected).toHaveFocus();
    await act(async () => retryRelease({
      data: [...logs, { date: "2026-03-30", xp_earned: 15 }], error: null,
    }));
    await waitFor(() => expect(useAppStore.getState().xpToday).toBe(15));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /80 XP/ })).toBe(selected);
    expect(selected).toHaveFocus();
    expect(selected).toHaveAttribute("tabindex", "0");
    expect(screen.getAllByRole("button").filter((button) => button.tabIndex === 0)).toEqual([selected]);
    expect(activityReads).toHaveBeenCalledTimes(3);
    unmount();
    act(() => {
      vi.setSystemTime(new Date(2026, 2, 31, 0, 1));
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("focus"));
    });
    expect(activityReads).toHaveBeenCalledTimes(3);
  } finally {
    visibility.mockRestore();
    vi.useRealTimers();
  }
});

test("never carries a held rollover grid into another owner's workspace", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 2, 29, 23, 59));
  const logs = [{ date: "2026-03-22", xp_earned: 80 }];
  type Result = { data: typeof logs | null; error: null };
  let releaseOld!: (result: Result) => void;
  let releaseNew!: (result: Result) => void;
  const old = queryResult({ data: [], error: null });
  old.then = (fn: (result: Result) => unknown) =>
    new Promise<Result>((resolve) => { releaseOld = resolve; }).then(fn);
  const next = queryResult({ data: [], error: null });
  next.then = (fn: (result: Result) => unknown) =>
    new Promise<Result>((resolve) => { releaseNew = resolve; }).then(fn);
  const reads = vi.fn().mockReturnValueOnce(queryResult({ data: logs, error: null }))
    .mockReturnValueOnce(old).mockReturnValueOnce(next);
  mockSupabaseClient.from.mockImplementation((table: string) =>
    table === "daily_logs" ? reads() : queryResult({ data: [], error: null }),
  );
  function Workspace({ owner }: { owner: string }) {
    useDataSync(owner);
    return <><button>Outside</button><ActivityHeatmap owner={owner} /></>;
  }
  try {
    const { rerender } = render(<Workspace owner="rollover-owner-a" />);
    const selected = await screen.findByRole("button", { name: /80 XP/ });
    const outside = screen.getByRole("button", { name: "Outside" });
    act(() => outside.focus());
    act(() => {
      vi.setSystemTime(new Date(2026, 2, 30, 0, 1));
      window.dispatchEvent(new Event("focus"));
    });
    await waitFor(() => expect(releaseOld).toBeTypeOf("function"));
    expect(selected).toBeInTheDocument();
    expect(outside).toHaveFocus();
    rerender(<Workspace owner="rollover-owner-b" />);
    await waitFor(() => expect(releaseNew).toBeTypeOf("function"));
    expect(screen.queryByRole("button", { name: /80 XP/ })).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Loading activity history");
    await act(async () => releaseOld({ data: logs, error: null }));
    expect(screen.queryByRole("button", { name: /80 XP/ })).not.toBeInTheDocument();
    await act(async () => releaseNew({ data: [{ date: "2026-03-30", xp_earned: 15 }], error: null }));
    await waitFor(() => expect(screen.getByRole("button", { name: /15 XP/ })).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: /80 XP/ })).not.toBeInTheDocument();
    expect(outside).toHaveFocus();
    expect(useAppStore.getState().xpToday).toBe(15);
  } finally {
    vi.useRealTimers();
  }
});

test("shares a visibility retry of an initial error with focus, but supersedes it on a new day", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 2, 29, 23, 59));
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  type Result = { data: { date: string; xp_earned: number }[] | null; error: { message: string } | null };
  let retryRelease!: (result: Result) => void;
  let nextRelease!: (result: Result) => void;
  const retry = queryResult({ data: [], error: null });
  retry.then = (fn: (result: Result) => unknown) =>
    new Promise<Result>((resolve) => { retryRelease = resolve; }).then(fn);
  const next = queryResult({ data: [], error: null });
  next.then = (fn: (result: Result) => unknown) =>
    new Promise<Result>((resolve) => { nextRelease = resolve; }).then(fn);
  const reads = vi.fn().mockReturnValueOnce(queryResult({ data: null, error: { message: "offline" } }))
    .mockReturnValueOnce(retry).mockReturnValueOnce(next);
  mockSupabaseClient.from.mockImplementation((table: string) =>
    table === "daily_logs" ? reads() : queryResult({ data: [], error: null }),
  );
  try {
    renderHook(() => useDataSync("visibility-initial-error"));
    await waitFor(() => expect(useActivityStore.getState().snapshot?.status).toBe("error"));
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("focus"));
      window.dispatchEvent(new Event("focus"));
    });
    await waitFor(() => expect(retryRelease).toBeTypeOf("function"));
    expect(reads).toHaveBeenCalledTimes(2);
    act(() => {
      vi.setSystemTime(new Date(2026, 2, 30, 0, 1));
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("focus"));
    });
    await waitFor(() => expect(nextRelease).toBeTypeOf("function"));
    expect(reads).toHaveBeenCalledTimes(3);
    expect(next.lte).toHaveBeenCalledWith("date", "2026-03-30");
    await act(async () => retryRelease({ data: [{ date: "2026-03-29", xp_earned: 99 }], error: null }));
    expect(useAppStore.getState().xpToday).toBe(0);
    expect(useActivityStore.getState().snapshot?.status).toBe("loading");
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("focus"));
    });
    expect(reads).toHaveBeenCalledTimes(3);
    await act(async () => nextRelease({ data: [{ date: "2026-03-30", xp_earned: 15 }], error: null }));
    await waitFor(() => expect(useAppStore.getState().xpToday).toBe(15));
    expect(useActivityStore.getState().snapshot).toMatchObject({ owner: "visibility-initial-error", status: "ready" });
  } finally {
    visibility.mockRestore();
    vi.useRealTimers();
  }
});
