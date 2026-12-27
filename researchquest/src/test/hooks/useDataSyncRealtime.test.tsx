import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { useDataSync } from "../../hooks/useDataSync";
import { useNotes } from "../../hooks/useNotes";
import { usePapers } from "../../hooks/usePapers";
import { clearListCache } from "../../lib/idbCache";
import { compareNewestLibraryRows } from "../../lib/libraryContinuation";
import { useAppStore, useShellStore } from "../../store/appStore";
import { useLibraryPagingStore } from "../../store/libraryPagingStore";
import { mockSupabaseClient } from "../mocks/supabase";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), loading: vi.fn() },
}));
vi.mock("../../utils/gamification", async (original) => ({
  ...(await original<object>()),
  awardXP: vi.fn().mockResolvedValue(null),
  notifyGamificationResult: vi.fn(),
}));

type Row = { id: string; user_id: string; title: string; updated_at: string };
type Table = "notes" | "papers" | "ideas" | "tasks";
type Result = { data: unknown; error: { message: string; code?: string } | null };

const TABLES = ["notes", "papers", "ideas", "tasks"] as const;
const REVISION = {
  old: "2026-01-01T00:00:00.000100+00:00",
  // Same millisecond as `old`: only a microsecond comparison can order them.
  a: "2026-01-01T00:00:00.000200+00:00",
  b: "2026-01-01T00:00:00.000300+00:00",
  c: "2026-01-02T00:00:00+00:00",
};

const row = (id: string, updated_at = REVISION.old, extra: Partial<Row> = {}): Row => ({
  id, user_id: "user-1", title: id, updated_at,
  ...{ markdown_body: "", tags: [], authors: [], status: "To Read", stage: "Seed" }, ...extra,
});
const page = (from: number, size: number) => Array.from({ length: size }, (_, i) =>
  row(`row-${String(from + i).padStart(3, "0")}`));

/** Replies queued per table; a table with nothing queued returns an empty list. */
let replies: Record<string, (Result | Promise<Result>)[]>;
let reads: { table: string; kind: "first" | "older" | "item" }[];
let updates: Promise<Result>[];

function builder(table: string) {
  let kind: "first" | "older" | "item" = "first";
  let updating = false;
  // Tasks take a second, paged read of completed rows; the queued replies are for open ones.
  let completedTasks = false;
  const run = () => {
    if (updating) return updates.shift() ?? { data: null, error: { message: "Unexpected update" } };
    if (completedTasks) return { data: [], error: null };
    reads.push({ table, kind });
    return replies[table]?.shift() ?? { data: kind === "item" ? null : [], error: null };
  };
  const chain: Record<string, unknown> = {};
  for (const method of ["select", "is", "gte", "lte", "order", "range", "limit"]) chain[method] = () => chain;
  chain.eq = (column: string, value: unknown) => { completedTasks ||= column === "completed" && value === true; return chain; };
  chain.or = () => { kind = "older"; return chain; };
  chain.update = () => { updating = true; return chain; };
  chain.maybeSingle = () => { kind = "item"; return Promise.resolve(run()); };
  chain.single = () => Promise.resolve(run());
  chain.then = (done: (value: unknown) => unknown, failed: (error: unknown) => unknown) =>
    Promise.resolve(run()).then(done, failed);
  return chain;
}

function held() {
  let release!: (result: Result) => void;
  const promise = new Promise<Result>((resolve) => { release = resolve; });
  return { promise, release: (result: Result) => act(async () => { release(result); await promise; }) };
}

type Channel = { filter?: string; event: (payload: unknown) => void; status: (status: string) => void };
let channels: Record<string, Channel>;
const channel = (table: Table, user = "user-1") => channels[`${table}_realtime_sync_${user}`]!;
const emit = (table: Table, eventType: string, value: Row, user?: string) => act(() =>
  channel(table, user).event(eventType === "DELETE" ? { eventType, old: { id: value.id }, new: {} } : { eventType, new: value }));

const state = () => useAppStore.getState();
/** Newest first. Tasks are shown by due date instead; these tests are about which rows are there. */
const rows = (table: Table) => ([...state()[table]] as unknown as Row[]).sort(compareNewestLibraryRows);
const ids = (table: Table) => rows(table).map((item) => item.id);
const readsOf = (table: Table) => reads.filter((read) => read.table === table).map((read) => read.kind);
const ok = (data: unknown): Result => ({ data, error: null });

const settled = () => waitFor(() => {
  expect([state().notesLoading, state().papersLoading, state().ideasLoading, state().tasksLoading]).toEqual([false, false, false, false]);
});
async function start(initial: Partial<Record<Table, Row[]>> = {}) {
  for (const [table, data] of Object.entries(initial)) replies[table] = [ok(data)];
  const hook = renderHook(({ id }) => useDataSync(id), { initialProps: { id: "user-1" } });
  await settled();
  reads = [];
  return hook;
}
/** Drop the connection, then report it healthy and let the recovery debounce run. */
async function reconnect(...tables: Table[]) {
  act(() => tables.forEach((table) => channel(table).status("CHANNEL_ERROR")));
  act(() => tables.forEach((table) => channel(table).status("SUBSCRIBED")));
  await act(() => vi.advanceTimersByTimeAsync(500));
}

beforeEach(async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date("2026-01-03T00:00:00Z") });
  vi.clearAllMocks();
  await clearListCache();
  replies = {};
  reads = [];
  updates = [];
  channels = {};
  mockSupabaseClient.from.mockImplementation(((table: string) => builder(table)) as never);
  mockSupabaseClient.channel.mockImplementation(((name: string) => {
    const entry: Channel = { event: () => {}, status: () => {} };
    channels[name] = entry;
    const api = {
      on: (_type: string, { filter }: { filter: string }, handler: Channel["event"]) => { Object.assign(entry, { filter, event: handler }); return api; },
      subscribe: (status: Channel["status"]) => { entry.status = status; return api; },
      unsubscribe: () => {},
    };
    return api;
  }) as never);
  useAppStore.setState({
    notes: [], papers: [], ideas: [], tasks: [],
    selectedNote: null, selectedPaper: null, selectedIdea: null, selectedTask: null,
    notesLoading: false, papersLoading: false, ideasLoading: false, tasksLoading: false,
    dataSyncErrors: { notes: null, papers: null, ideas: null, tasks: null },
  });
});
afterEach(() => { vi.useRealTimers(); });

const select = (table: Table, value: Row) => act(() => useAppStore.setState({
  [{ notes: "selectedNote", papers: "selectedPaper", ideas: "selectedIdea", tasks: "selectedTask" }[table]]: value,
} as never));
const selectedOf = (table: Table) => ({
  notes: state().selectedNote, papers: state().selectedPaper, ideas: state().selectedIdea, tasks: state().selectedTask,
})[table];

describe("connection gaps (#938)", () => {
  test.each(TABLES)("%s: a row removed while disconnected disappears after one refresh", async (table) => {
    await start({ [table]: [row("kept"), row("removed")] });
    act(() => TABLES.forEach((name) => channel(name).status("SUBSCRIBED")));
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    expect(reads).toEqual([]);

    select(table, rows(table)[1]!);
    replies[table] = [ok([row("kept")])];
    await reconnect(table);
    await waitFor(() => expect(ids(table)).toEqual(["kept"]));
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(reads).toEqual([{ table, kind: "first" }]);
    // The note editor may hold an unsaved draft, so it stays open.
    expect(selectedOf(table)?.id).toBe(table === "notes" ? "removed" : undefined);
  });

  test.each(TABLES)("%s: a manual refresh reads current rows and stamps the check while events are silent", async (table) => {
    await start({ [table]: [row("kept"), row("removed")] });
    const checkedAt = () => useShellStore.getState().dataSyncStatus[table]?.checkedAt ?? 0;
    const before = checkedAt();
    expect(before).toBeGreaterThan(0);

    await act(() => vi.advanceTimersByTimeAsync(60_000));
    replies[table] = [ok([row("added", REVISION.c), row("kept")])];
    act(() => state().retryDataSync(table, true));
    await waitFor(() => expect(ids(table)).toEqual(["added", "kept"]));
    expect(checkedAt()).toBeGreaterThanOrEqual(before + 60_000);
    expect(reads).toEqual([{ table, kind: "first" }]);
  });

  test("a flapping connection causes one refresh", async () => {
    await start({ notes: [row("kept"), row("removed")] });
    replies.notes = [ok([row("kept")])];
    for (const status of ["CHANNEL_ERROR", "SUBSCRIBED", "TIMED_OUT", "SUBSCRIBED", "CLOSED", "SUBSCRIBED"]) {
      act(() => channel("notes").status(status));
    }
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(readsOf("notes")).toEqual(["first"]);
    expect(ids("notes")).toEqual(["kept"]);
  });

  test.each(["reconnect", "manual refresh"])("a %s checks the older pages and the open record on screen", async (trigger) => {
    const all = page(1, 150);
    const linked = row("row-900");
    await start({ papers: all.slice(0, 100) });
    replies.papers = [ok(all.slice(100))];
    await act(() => useLibraryPagingStore.getState().pages.papers!.loadOlder());
    act(() => state().setPapers([...state().papers, linked as never]));
    select("papers", linked);
    expect(ids("papers")).toHaveLength(151);
    reads = [];

    // row-120 and the open record were deleted during the gap. A full second
    // page means the open record could still exist beyond it.
    const later = page(151, 60);
    const remaining = [...all.filter((item) => item.id !== "row-120"), ...later];
    replies.papers = [ok(remaining.slice(0, 100)), ok(remaining.slice(100, 200)), ok(null)];
    if (trigger === "reconnect") await reconnect("papers");
    else act(() => state().retryDataSync("papers", true));
    await waitFor(() => expect(ids("papers")).not.toContain("row-120"));
    expect(ids("papers")).not.toContain("row-900");
    expect(state().selectedPaper).toBeNull();
    expect(ids("papers")).toEqual(remaining.slice(0, 200).map((item) => item.id));
    expect(readsOf("papers")).toEqual(["first", "older", "item"]);
  });

  test("a failed recovery offers Retry, which still checks every row", async () => {
    const all = page(1, 101);
    await start({ ideas: all.slice(0, 100) });
    replies.ideas = [ok(all.slice(100))];
    await act(() => useLibraryPagingStore.getState().pages.ideas!.loadOlder());
    replies.ideas = [{ data: null, error: { message: "offline" } }];
    await reconnect("ideas");
    await waitFor(() => expect(state().dataSyncErrors.ideas?.message).toBe("Failed to load ideas."));
    expect(ids("ideas")).toHaveLength(101);

    replies.ideas = [ok(all.slice(0, 100)), ok([])];
    act(() => state().retryDataSync("ideas"));
    await waitFor(() => expect(ids("ideas")).toHaveLength(100));
    expect(state().dataSyncErrors.ideas).toBeNull();
  });
});

describe("local edits", () => {
  test.each([
    ["rejected", { data: null, error: { message: "no", code: "23514" } }, "Remote edit"],
    ["saved", ok([row("p", "2026-01-02T00:00:05+00:00", { title: "Mine" })]), "Mine"],
  ] as const)("a refresh leaves an unsaved edit visible; once %s the newest revision shows", async (_name, result, title) => {
    await start({ papers: [row("p")] });
    const crud = renderHook(() => usePapers("user-1"));
    const save = held();
    updates = [save.promise];
    let saving!: Promise<boolean>;
    act(() => { saving = crud.result.current.updatePaper("p", { title: "Mine" }); });
    replies.papers = [ok([row("p", REVISION.c, { title: "Remote edit" })])];
    await reconnect("papers");
    await waitFor(() => expect(readsOf("papers")).toEqual(["first"]));
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(rows("papers")[0]?.title).toBe("Mine");

    await save.release(result);
    await act(async () => { await saving; });
    expect(rows("papers")[0]?.title).toBe(title);
  });

  test("the echo of an earlier save does not undo a newer pending edit", async () => {
    await start({ notes: [row("n")] });
    const crud = renderHook(() => useNotes("user-1"));
    const [first, second] = [held(), held()];
    updates = [first.promise, second.promise];
    act(() => {
      void crud.result.current.updateNote("n", { title: "One" });
      void crud.result.current.updateNote("n", { title: "Two" });
    });
    emit("notes", "UPDATE", row("n", REVISION.a, { title: "One" }));
    expect(rows("notes")[0]?.title).toBe("Two");
    await first.release(ok([{ id: "n", updated_at: REVISION.a }]));
    expect(rows("notes")[0]?.title).toBe("Two");
    await second.release(ok([{ id: "n", updated_at: REVISION.b }]));
    await waitFor(() => expect(rows("notes")[0]).toMatchObject({ title: "Two", updated_at: REVISION.b }));
  });

  test("a device clock that runs ahead does not block later remote edits", async () => {
    await start({ notes: [row("n")] });
    const crud = renderHook(() => useNotes("user-1"));
    updates = [Promise.resolve(ok([{ id: "n", updated_at: REVISION.b }]))];
    // This device says 3 January; the database is still on 1 January.
    await act(async () => { await crud.result.current.updateNote("n", { title: "Mine" }); });
    expect(rows("notes")[0]).toMatchObject({ title: "Mine", updated_at: REVISION.b });
    emit("notes", "UPDATE", row("n", REVISION.c, { title: "Remote" }));
    expect(rows("notes")[0]?.title).toBe("Remote");
  });
});

describe("changes during a list read (#941)", () => {
  test.each(TABLES)("%s: an INSERT and a DELETE survive the stale response", async (table) => {
    await start({ [table]: [row("kept"), row("removed")] });
    const response = held();
    replies[table] = [response.promise];
    act(() => state().retryDataSync(table));
    await waitFor(() => expect(readsOf(table)).toEqual(["first"]));
    emit(table, "INSERT", row("added", REVISION.a));
    emit(table, "DELETE", row("removed"));
    emit(table, "UPDATE", row("kept", REVISION.b, { title: "Updated" }));
    await response.release(ok([row("kept"), row("removed")]));
    await settled();
    expect(rows(table).map((item) => [item.id, item.title])).toEqual([["kept", "Updated"], ["added", "added"]]);
    expect(readsOf(table)).toEqual(["first"]);
  });

  test("changes during the very first read survive it", async () => {
    const response = held();
    // Until a row has been read, an update cannot be known to be whole, so it is read by itself.
    replies.notes = [response.promise, ok(row("unseen", REVISION.a))];
    renderHook(() => useDataSync("user-1"));
    await waitFor(() => expect(readsOf("notes")).toEqual(["first"]));
    emit("notes", "INSERT", row("added", REVISION.a));
    emit("notes", "UPDATE", row("unseen", REVISION.a));
    emit("notes", "DELETE", row("removed"));
    await response.release(ok([row("unseen"), row("removed")]));
    await settled();
    expect(rows("notes").map((item) => [item.id, item.updated_at])).toEqual([["added", REVISION.a], ["unseen", REVISION.a]]);
  });

  test("a local delete is not undone by a response that predates it", async () => {
    await start({ ideas: [row("kept"), row("removed")] });
    const response = held();
    replies.ideas = [response.promise];
    act(() => state().retryDataSync("ideas"));
    await waitFor(() => expect(readsOf("ideas")).toEqual(["first"]));
    act(() => state().setIdeas(state().ideas.filter((item) => item.id !== "removed")));
    await response.release(ok([row("kept"), row("removed")]));
    await settled();
    expect(ids("ideas")).toEqual(["kept"]);
  });
});

describe("out-of-order events (#1057)", () => {
  test.each(TABLES)("%s: revision A after revision B changes neither the list nor the selection", async (table) => {
    await start({ [table]: [row("r")] });
    select(table, rows(table)[0]!);
    const b = row("r", REVISION.b, { title: "B" });
    emit(table, "UPDATE", b);
    const selected = selectedOf(table);
    for (const type of ["UPDATE", "INSERT"]) emit(table, type, row("r", REVISION.a, { title: "A" }));
    expect(rows(table)).toEqual([b]);
    expect(selectedOf(table)).toBe(selected);
    expect(selected?.title).toBe(table === "notes" ? "r" : "B");
  });

  test.each(TABLES)("%s: a late UPDATE does not bring back a deleted row, but an INSERT does", async (table) => {
    await start({ [table]: [row("r")] });
    emit(table, "DELETE", row("r"));
    emit(table, "UPDATE", row("r", REVISION.a));
    expect(ids(table)).toEqual([]);
    emit(table, "INSERT", row("r", REVISION.c));
    expect(ids(table)).toEqual(["r"]);
  });
});

describe("account switches", () => {
  const theirs = row("theirs", REVISION.old, { user_id: "user-2" });
  const mine = row("mine", REVISION.c);

  test.each(TABLES)("%s: nothing from the previous account reaches the next one", async (table) => {
    const hook = await start({ [table]: [row("mine")] });
    // Leave a read, its buffered events and a recovery timer pending.
    const response = held();
    replies[table] = [response.promise, ok([theirs])];
    act(() => state().retryDataSync(table));
    await waitFor(() => expect(readsOf(table)).toEqual(["first"]));
    emit(table, "INSERT", mine);
    act(() => { channel(table).status("CHANNEL_ERROR"); channel(table).status("SUBSCRIBED"); });

    hook.rerender({ id: "user-2" });
    await settled();
    emit(table, "INSERT", mine);
    emit(table, "UPDATE", mine);
    emit(table, "INSERT", mine, "user-2");
    emit(table, "DELETE", theirs);
    act(() => { channel(table).status("CLOSED"); channel(table).status("SUBSCRIBED"); });
    await response.release(ok([mine]));
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(rows(table)).toEqual([theirs]);
    expect(selectedOf(table)).toBeNull();
    expect(readsOf(table)).toEqual(["first", "first"]);
  });

  test("a save that settles after the switch does not replay the old account's rows", async () => {
    const hook = await start({ papers: [row("mine")] });
    const crud = renderHook(() => usePapers("user-1"));
    const save = held();
    updates = [save.promise];
    act(() => { void crud.result.current.updatePaper("mine", { title: "Draft" }); });
    emit("papers", "UPDATE", mine);
    expect(rows("papers")[0]?.title).toBe("Draft");
    replies.papers = [ok([theirs])];
    hook.rerender({ id: "user-2" });
    await settled();
    await save.release({ data: null, error: { message: "no", code: "23514" } });
    expect(rows("papers")).toEqual([theirs]);
  });

  test("discards rows a read returned for another account", async () => {
    await start({ notes: [row("mine"), theirs] });
    expect(ids("notes")).toEqual(["mine"]);
  });
});

describe("events that leave out large columns", () => {
  const long = "A long description. ".repeat(200);
  const whole = (updated_at: string, extra: Partial<Row> & Record<string, unknown> = {}) =>
    ({ ...row("idea", updated_at), description: long, stage: "Seed", ...extra }) as Row;
  const partial = (updated_at: string, extra: Record<string, unknown> = {}) => {
    const event = { ...whole(updated_at), ...extra } as Row & { description?: string };
    delete event.description;
    return event;
  };

  test("the text stays, and the change is read from the server", async () => {
    await start({ ideas: [whole(REVISION.old)] });
    select("ideas", rows("ideas")[0]!);
    replies.ideas = [ok(whole(REVISION.b, { stage: "Mature" }))];
    await emit("ideas", "UPDATE", partial(REVISION.b, { stage: "Mature" }));
    await waitFor(() => expect(rows("ideas")[0]).toMatchObject({ stage: "Mature", description: long }));
    expect(selectedOf("ideas")).toMatchObject({ stage: "Mature", description: long });
    expect(readsOf("ideas")).toEqual(["item"]);
  });

  test("a row not on screen arrives whole", async () => {
    await start({ ideas: [{ ...whole(REVISION.old), id: "other" }] });
    replies.ideas = [ok(whole(REVISION.b))];
    await emit("ideas", "UPDATE", partial(REVISION.b));
    await waitFor(() => expect(rows("ideas").find((item) => item.id === "idea")).toMatchObject({ description: long }));
  });

  test("a failed read is tried once more; then the row stays until the next refresh checks it", async () => {
    await start({ ideas: [whole(REVISION.old)] });
    const failed = { data: null, error: { message: "offline" } };
    replies.ideas = [failed, ok(whole(REVISION.a)), failed, failed];
    await emit("ideas", "UPDATE", partial(REVISION.a));
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    expect(rows("ideas")).toEqual([whole(REVISION.a)]);

    await emit("ideas", "UPDATE", partial(REVISION.b));
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    expect(rows("ideas")).toEqual([whole(REVISION.a)]);
    replies.ideas = [ok([whole(REVISION.b)])];
    act(() => useShellStore.getState().retryDataSync("ideas"));
    await waitFor(() => expect(rows("ideas")[0]?.updated_at).toBe(REVISION.b));
  });

  test("a burst of changes ends on the newest revision with at most one read at a time", async () => {
    await start({ ideas: [whole(REVISION.old)] });
    const first = held();
    replies.ideas = [first.promise, ok(whole(REVISION.c))];
    await emit("ideas", "UPDATE", partial(REVISION.a));
    await emit("ideas", "UPDATE", partial(REVISION.b));
    await emit("ideas", "UPDATE", partial(REVISION.c));
    expect(readsOf("ideas")).toEqual(["item"]);
    await first.release(ok(whole(REVISION.a)));
    await waitFor(() => expect(rows("ideas")[0]?.updated_at).toBe(REVISION.c));
    expect(readsOf("ideas")).toEqual(["item", "item"]);
  });

  test("the echo of our own save reveals what another device changed just before it", async () => {
    // A save answers with its new revision only, so the row shows it with the old text.
    await start({ ideas: [whole(REVISION.b)] });
    replies.ideas = [ok(whole(REVISION.b, { description: "Rewritten elsewhere" }))];
    await emit("ideas", "UPDATE", partial(REVISION.b));
    await waitFor(() => expect(rows("ideas")[0]).toMatchObject({ description: "Rewritten elsewhere" }));
  });

  test("an older event needs no read", async () => {
    await start({ ideas: [whole(REVISION.b)] });
    await emit("ideas", "UPDATE", partial(REVISION.a));
    expect(readsOf("ideas")).toEqual([]);
  });
});

test("asks the server for this account's changes only", async () => {
  await start();
  expect(Object.keys(channels)).toHaveLength(TABLES.length + 2);
  expect(new Set(Object.values(channels).map(({ filter }) => filter))).toEqual(new Set(["user_id=eq.user-1"]));
});
