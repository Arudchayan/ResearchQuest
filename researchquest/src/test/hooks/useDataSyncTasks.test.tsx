import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { useDataSync } from "../../hooks/useDataSync";
import { cacheKeyForList, clearListCache, readListCache } from "../../lib/idbCache";
import { useAppStore } from "../../store/appStore";
import { useLibraryPagingStore } from "../../store/libraryPagingStore";
import type { Task } from "../../types/database";
import { mockSupabaseClient } from "../mocks/supabase";
import { tableReads } from "../mocks/tableReads";

const owner = "task-owner";
const state = () => useAppStore.getState();
const page = () => useLibraryPagingStore.getState().pages.tasks;

const task = (id: string, over: Partial<Task> = {}): Task => ({
  id, user_id: owner, title: id, priority: "medium", completed: false,
  created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00.000001+00:00", ...over,
});
const many = (count: number, prefix: string, over: Partial<Task> = {}) =>
  Array.from({ length: count }, (_, i) => task(`${prefix}-${String(i).padStart(5, "0")}`, over));
const open = () => state().tasks.filter((row) => !row.completed);
const completed = () => state().tasks.filter((row) => row.completed);

/** The handler and status callback of the one tasks channel. */
function tasksChannel() {
  const index = mockSupabaseClient.channel.mock.calls.findIndex(([name]) => name === `tasks_realtime_sync_${owner}`);
  const { on, subscribe } = mockSupabaseClient.channel.mock.results[index]!.value;
  return { emit: on.mock.calls[0][2], status: subscribe.mock.calls[0][0] };
}

function serve(rows: Task[], maxRows?: number) {
  const reads = tableReads({ tasks: rows as unknown as Record<string, unknown>[] }, maxRows);
  mockSupabaseClient.from.mockImplementation(reads.from as never);
  return () => reads.requests.filter(({ table }) => table === "tasks").map(({ returned }) => returned);
}

async function start() {
  const hook = renderHook(() => useDataSync(owner));
  await waitFor(() => expect(state().dataSyncStatus.tasks?.checkedAt).toBeTruthy());
  return hook;
}

beforeEach(async () => {
  vi.clearAllMocks();
  await clearListCache();
  state().clearDataSyncErrors();
  useAppStore.setState({ tasks: [], selectedTask: null, tasksLoading: false });
});

it.each([["PostgREST's default cap", 1_000], ["a lower cap", 300]])(
  "loads all 2,500 open tasks under %s and pages completed ones on demand", async (_name, maxRows) => {
    const read = serve([
      // Overdue work must not depend on where a task falls in the page order.
      ...many(2_500, "open"), ...many(230, "done", { completed: true }),
      task("theirs", { user_id: "someone-else" }),
    ], maxRows);
    const { unmount } = await start();

    expect(open()).toHaveLength(2_500);
    expect(new Set(state().tasks.map(({ id }) => id)).size).toBe(2_600);
    expect(completed().map(({ id }) => id).sort()).toEqual(many(100, "done").map(({ id }) => id));
    expect(read()).toContain(Math.min(500, maxRows));
    // The saved copy holds every open task too, so a cold start misses nothing due.
    await waitFor(async () => expect((await readListCache(cacheKeyForList("tasks", owner)))?.data).toHaveLength(2_600));

    await act(() => page()!.loadOlder());
    await act(() => page()!.loadOlder());
    expect(completed()).toHaveLength(230);
    expect(page()?.done).toBe(true);
    unmount();
  });

it("lists tasks by due date, not by edit time", async () => {
  serve([
    task("undated"), task("later", { due_date: "2026-03-01" }), task("sooner", { due_date: "2026-02-01" }),
  ]);
  const { unmount } = await start();
  expect(state().tasks.map(({ id }) => id)).toEqual(["sooner", "later", "undated"]);
  act(() => tasksChannel().emit({ eventType: "INSERT", old: {}, new: task("first", { due_date: "2026-01-02" }) }));
  expect(state().tasks.map(({ id }) => id)).toEqual(["first", "sooner", "later", "undated"]);
  unmount();
});

it("keeps the newer copy of a task completed between the two reads", async () => {
  const rows = [task("moving")];
  const reads = tableReads({ tasks: rows as never });
  mockSupabaseClient.from.mockImplementation(((table: string) => {
    const query = reads.from(table);
    const { eq } = query;
    query.eq = (column: string, value: unknown) => {
      if (column === "completed" && value === true) {
        return tableReads({ tasks: [task("moving", { completed: true, updated_at: "2026-01-02T00:00:00Z" })] as never })
          .from(table).eq(column, value);
      }
      return eq(column, value);
    };
    return query;
  }) as never);
  const { unmount } = await start();
  expect(state().tasks.map(({ id, completed }) => [id, completed])).toEqual([["moving", true]]);
  unmount();
});

it("rereads older completed pages after a gap without losing or reviving any", async () => {
  const rows = [...many(5, "open"), ...many(150, "done", { completed: true })];
  serve(rows);
  const { unmount } = await start();
  await act(() => page()!.loadOlder());
  expect(completed()).toHaveLength(150);

  // While offline: an old completed task is deleted and forty open ones are added.
  serve([...rows.filter(({ id }) => id !== "done-00140"), ...many(40, "new")]);
  act(() => { tasksChannel().status("CHANNEL_ERROR"); tasksChannel().status("SUBSCRIBED"); });
  await waitFor(() => expect(open()).toHaveLength(45));
  expect(completed()).toHaveLength(149);
  expect(state().tasks.some(({ id }) => id === "done-00140")).toBe(false);
  unmount();
});

it("keeps rows on screen with a stale notice when the server is busy, and recovers on Retry", async () => {
  serve([task("visible")]);
  const { unmount } = await start();
  const working = mockSupabaseClient.from.getMockImplementation()!;
  const busy: Record<string, unknown> = {};
  for (const method of ["select", "eq", "gt", "or", "order", "limit", "gte", "lte"]) busy[method] = () => busy;
  busy.then = (done: (value: unknown) => unknown) =>
    Promise.resolve({ data: null, error: { message: "Too many requests", status: 429 } }).then(done);
  mockSupabaseClient.from.mockImplementation((() => busy) as never);

  act(() => state().retryDataSync("tasks"));
  await waitFor(() => expect(state().dataSyncErrors.tasks?.message).toMatch(/may be out of date/));
  expect(state().tasks.map(({ id }) => id)).toEqual(["visible"]);

  mockSupabaseClient.from.mockImplementation(working);
  act(() => state().retryDataSync("tasks"));
  await waitFor(() => expect(state().dataSyncErrors.tasks).toBeNull());
  unmount();
});

it("adds the readable open tasks but reports a damaged one", async () => {
  serve([task("whole"), { ...task("damaged"), subtasks: "not a list" } as never]);
  const { unmount } = renderHook(() => useDataSync(owner));
  await waitFor(() => expect(state().dataSyncErrors.tasks).not.toBeNull());
  expect(state().tasks.map(({ id }) => id)).toEqual(["whole"]);
  unmount();
});
