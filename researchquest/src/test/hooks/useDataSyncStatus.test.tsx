import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useDataSync } from "../../hooks/useDataSync";
import { useTasks } from "../../hooks/useTasks";
import { LIST_READ_TIMEOUT_MS } from "../../lib/boundedRead";
import { cacheKeyForList, clearListCache, readListCache, writeListCache } from "../../lib/idbCache";
import { resourcePhase } from "../../store/shellStore";
import { useAppStore } from "../../store/appStore";
import { mockSupabaseClient } from "../mocks/supabase";

type Result = { data: unknown; error: unknown };

/** A query that settles when the test says so. */
function deferred() {
  let resolve!: (result: Result) => void;
  const promise = new Promise<Result>((done) => { resolve = done; });
  return { promise, resolve };
}

function query(result: () => Promise<Result>) {
  const builder: any = {};
  for (const method of ["select", "eq", "gte", "lte", "range", "or", "order", "limit"]) {
    builder[method] = () => builder;
  }
  builder.then = (done: (value: Result) => unknown, fail?: (error: unknown) => unknown) => result().then(done, fail);
  return builder;
}

const empty = () => Promise.resolve({ data: [], error: null });
const reply = (table: string, result: () => Promise<Result>) =>
  mockSupabaseClient.from.mockImplementation((name: string) => query(name === table ? result : empty));

const row = (id: string, over: object = {}) => ({
  id, user_id: "status-user", title: id, markdown_body: "", tags: [], authors: [],
  created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-02T00:00:00Z", ...over,
});

const state = () => useAppStore.getState();
const phase = () => resourcePhase(state().dataSyncStatus.notes, state().dataSyncErrors.notes);
const refresh = () => act(() => state().retryDataSync("notes", true));

beforeEach(async () => {
  await clearListCache();
  state().clearDataSyncErrors();
  useAppStore.setState({ notes: [], papers: [], ideas: [], tasks: [], notesLoading: false, tasksLoading: false });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("loads once, then keeps an empty list's empty state while it refreshes", async () => {
  const first = deferred();
  reply("notes", () => first.promise);
  const { unmount } = renderHook(() => useDataSync("status-user"));

  expect(state().notesLoading).toBe(true);
  expect(phase()).toBe("loading");
  await act(async () => first.resolve({ data: [], error: null }));
  await waitFor(() => expect(phase()).toBe("ready"));

  const second = deferred();
  reply("notes", () => second.promise);
  refresh();
  expect(state().notesLoading).toBe(false);
  expect(phase()).toBe("refreshing");
  await act(async () => second.resolve({ data: [], error: null }));
  await waitFor(() => expect(phase()).toBe("ready"));
  unmount();
});

it("ends the spinner at the deadline, keeps the saved list and lets retry work", async () => {
  await writeListCache(cacheKeyForList("notes", "status-user"), [row("saved")]);
  reply("notes", () => new Promise<Result>(() => {}));
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const { unmount } = renderHook(() => useDataSync("status-user"));
  await waitFor(() => expect(state().notes).toHaveLength(1));

  await act(() => vi.advanceTimersByTimeAsync(LIST_READ_TIMEOUT_MS));
  await waitFor(() => expect(state().dataSyncErrors.notes?.kind).toBe("timeout"));
  expect(state().notesLoading).toBe(false);
  expect(phase()).toBe("failed");
  expect(state().notes.map(({ id }) => id)).toEqual(["saved"]);

  reply("notes", () => Promise.resolve({ data: [row("saved"), row("fresh")], error: null }));
  act(() => state().retryDataSync("notes"));
  await waitFor(() => expect(state().notes).toHaveLength(2));
  expect(state().dataSyncErrors.notes).toBeNull();
  unmount();
});

it("adds the usable rows of a malformed read without removing or caching anything", async () => {
  reply("notes", () => Promise.resolve({ data: [row("kept")], error: null }));
  const { unmount } = renderHook(() => useDataSync("status-user"));
  await waitFor(() => expect(state().notes).toHaveLength(1));
  const key = cacheKeyForList("notes", "status-user");
  await waitFor(async () => expect((await readListCache(key))?.data).toHaveLength(1));

  reply("notes", () => Promise.resolve({ data: [row("new"), { title: "no id" }], error: null }));
  refresh();
  await waitFor(() => expect(state().dataSyncErrors.notes?.kind).toBe("contract"));
  expect(state().notes.map(({ id }) => id).sort()).toEqual(["kept", "new"]);
  expect((await readListCache(key))?.data).toHaveLength(1);
  unmount();
});

it("never rolls a newer task on screen back to the saved copy", async () => {
  const old = row("t1", { title: "Saved copy", updated_at: "2026-01-01T00:00:00Z" });
  await writeListCache(cacheKeyForList("tasks", "status-user"), [old]);
  useAppStore.setState({ tasks: [row("t1", { title: "Live edit" }), row("t2")] as never });
  const seen: string[] = [];
  const stop = useAppStore.subscribe(({ tasks }) => { seen.push(tasks.map((task) => task.title).join()); });
  const read = deferred();
  reply("tasks", () => read.promise);

  const { unmount } = renderHook(() => useTasks("status-user"));
  await waitFor(() => expect(state().dataSyncStatus.tasks?.cached).toBe(true));
  expect(state().tasks.map((task) => task.title).sort()).toEqual(["Live edit", "t2"]);
  expect(seen.some((titles) => titles.includes("Saved copy"))).toBe(false);
  stop();
  unmount();
});

it("never rolls a newer note on screen back to the saved copy", async () => {
  const saved = row("n1", { title: "Saved copy", updated_at: "2026-01-01T00:00:00Z" });
  await writeListCache(cacheKeyForList("notes", "status-user"), [saved]);
  const seen: string[] = [];
  const read = deferred();
  reply("notes", () => read.promise);
  // Start as this account, so the row on screen is its own.
  const first = renderHook(() => useDataSync("status-user"));
  first.unmount();
  useAppStore.setState({ notes: [row("n1", { title: "Live edit" })] as never });
  const stop = useAppStore.subscribe(({ notes }) => { seen.push(notes.map((note) => note.title).join()); });

  const { unmount } = renderHook(() => useDataSync("status-user"));
  await waitFor(() => expect(state().dataSyncStatus.notes?.cached).toBe(true));
  expect(state().notes.map((note) => note.title)).toEqual(["Live edit"]);
  expect(seen).not.toContain("Saved copy");
  stop();
  unmount();
});
