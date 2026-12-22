import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useNotes } from "../../hooks/useNotes";
import { usePapers } from "../../hooks/usePapers";
import { useTasks } from "../../hooks/useTasks";
import { resolveCompletedToday, useTodayPlanStore } from "../../store/todayPlanStore";
import { todayKey } from "../../utils/time";
import { useAppStore } from "../../store/appStore";
import { useShellStore } from "../../store/shellStore";
import { mockSupabaseClient } from "../mocks/supabase";
import type { Note, Paper, Task, UserProfile } from "../../types/database";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), loading: vi.fn() },
}));

vi.mock("../../utils/gamification", () => ({
  awardXP: vi.fn().mockResolvedValue(true),
  notifyGamificationResult: vi.fn(),
  XP_REWARDS: { CREATE_NOTE: 5, UPDATE_NOTE: 2, CREATE_PAPER: 5, UPDATE_PAPER_STATUS: 5, COMPLETE_TASK: 5 },
}));

const note: Note = {
  id: "note-1", user_id: "user-1", title: "Draft", markdown_body: "Body", tags: [],
  created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z",
};
const paper = {
  id: "paper-1", user_id: "user-1", title: "Paper", authors: [], status: "To Read",
  doi: null, source_url: null, topic_ids: [], abstract: null, publication_date: null,
  created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z",
} as unknown as Paper;

type Result = { data: unknown; error: unknown };

/** Each update call returns a promise the test settles by hand, in call order. */
function heldUpdates() {
  const resolvers: Array<(r: Result) => void> = [];
  const update = vi.fn(() => {
    const pending = new Promise<Result>((resolve) => resolvers.push(resolve));
    const chain: Record<string, unknown> = {};
    chain.eq = vi.fn(() => chain);
    chain.select = vi.fn(() => chain);
    chain.single = vi.fn(() => pending);
    chain.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => pending.then(res, rej);
    return chain;
  });
  mockSupabaseClient.from.mockImplementation(() => ({ update }) as never);
  return resolvers;
}

describe("overlapping saves to one record", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({
      notes: [note], notesLoading: false, selectedNote: note,
      papers: [paper], papersLoading: false, selectedPaper: paper,
    });
  });

  it("keeps newer edit B in list and selection when older save A is rejected afterwards (#942)", async () => {
    const resolvers = heldUpdates();
    const { result } = renderHook(() => useNotes("user-1"));
    let a!: Promise<boolean>;
    let b!: Promise<boolean>;
    act(() => { a = result.current.updateNote("note-1", { title: "A" }); });
    act(() => { b = result.current.updateNote("note-1", { title: "B" }); });
    await act(async () => { resolvers[1]!({ data: [{ id: "note-1" }], error: null }); await b; });
    await act(async () => { resolvers[0]!({ data: null, error: { message: "boom" } }); await a; });
    expect(useAppStore.getState().notes[0]?.title).toBe("B");
    expect(useAppStore.getState().selectedNote?.title).toBe("B");
  });

  it("reverts only the failed save's own fields when a newer save touched others", async () => {
    const resolvers = heldUpdates();
    const { result } = renderHook(() => useNotes("user-1"));
    let a!: Promise<boolean>;
    let b!: Promise<boolean>;
    act(() => { a = result.current.updateNote("note-1", { title: "A" }); });
    act(() => { b = result.current.updateNote("note-1", { markdown_body: "Body B" }); });
    await act(async () => { resolvers[0]!({ data: null, error: { message: "boom" } }); await a; });
    expect(useAppStore.getState().notes[0]).toMatchObject({ title: "Draft", markdown_body: "Body B" });
    await act(async () => { resolvers[1]!({ data: [{ id: "note-1" }], error: null }); await b; });
    expect(useAppStore.getState().selectedNote).toMatchObject({ title: "Draft", markdown_body: "Body B" });
  });

  it.each([false, true])("rolls two rejected writes back to the confirmed title (older response first: %s)", async (olderFirst) => {
    const release = heldUpdates();
    const { result } = renderHook(() => useNotes("user-1"));
    let a!: Promise<boolean>, b!: Promise<boolean>;
    act(() => { a = result.current.updateNote("note-1", { title: "A" }); });
    act(() => { b = result.current.updateNote("note-1", { title: "B" }); });
    const fail = { data: null, error: { message: "rejected" } };
    for (const i of olderFirst ? [0, 1] : [1, 0]) {
      await act(async () => { release[i]!(fail); await [a, b][i]; });
    }
    expect(useAppStore.getState().notes[0]?.title).toBe("Draft");
    expect(useAppStore.getState().selectedNote?.title).toBe("Draft");
  });

  it.each([
    [false, false], [false, true], [true, false], [true, true],
  ])("retains a confirmed repeated field (older failure first %s, same-value-only update %s)", async (olderFirst, sameOnly) => {
    const release = heldUpdates();
    const { result } = renderHook(() => useNotes("user-1"));
    let a!: Promise<boolean>, b!: Promise<boolean>;
    act(() => { a = result.current.updateNote("note-1", { title: "A" }); });
    act(() => { b = result.current.updateNote("note-1", sameOnly ? { title: "A" } : { title: "A", markdown_body: "Body B" }); });
    expect(release).toHaveLength(2);
    const failure = { data: null, error: { message: "rejected" } };
    const success = { data: [{ id: "note-1" }], error: null };
    for (const i of olderFirst ? [0, 1] : [1, 0]) {
      await act(async () => { release[i]!(i === 0 ? failure : success); await [a, b][i]; });
    }
    expect(await a).toBe(false);
    expect(await b).toBe(true);
    const expected = { title: "A", markdown_body: sameOnly ? "Body" : "Body B" };
    expect(useAppStore.getState().notes[0]).toMatchObject(expected);
    expect(useAppStore.getState().selectedNote).toMatchObject(expected);
  });

  it("restores the older confirmed write when the newer write fails", async () => {
    const release = heldUpdates();
    const { result } = renderHook(() => useNotes("user-1"));
    let a!: Promise<boolean>, b!: Promise<boolean>;
    act(() => { a = result.current.updateNote("note-1", { title: "A" }); });
    act(() => { b = result.current.updateNote("note-1", { title: "B" }); });
    await act(async () => { release[0]!({ data: [{ id: "note-1" }], error: null }); await a; });
    expect(useAppStore.getState().notes[0]?.title).toBe("B");
    await act(async () => { release[1]!({ data: null, error: { message: "rejected" } }); await b; });
    expect(useAppStore.getState().notes[0]?.title).toBe("A");
    expect(useAppStore.getState().selectedNote?.title).toBe("A");
  });

  it("still rolls back a lone failed save", async () => {
    const resolvers = heldUpdates();
    const { result } = renderHook(() => useNotes("user-1"));
    let a!: Promise<boolean>;
    act(() => { a = result.current.updateNote("note-1", { title: "A" }); });
    await act(async () => { resolvers[0]!({ data: null, error: { message: "boom" } }); await a; });
    expect(useAppStore.getState().notes[0]?.title).toBe("Draft");
    expect(useAppStore.getState().selectedNote?.title).toBe("Draft");
  });

  it("ignores an older confirmed row that arrives after the newer one (#1051)", async () => {
    const resolvers = heldUpdates();
    const { result } = renderHook(() => usePapers("user-1"));
    let a!: Promise<boolean>;
    let b!: Promise<boolean>;
    act(() => { a = result.current.updatePaper("paper-1", { title: "A" }); });
    act(() => { b = result.current.updatePaper("paper-1", { title: "B" }); });
    const row = (title: string, updated_at: string) => ({ data: { ...paper, title, updated_at }, error: null });
    await act(async () => { resolvers[1]!(row("B", "2026-12-02T00:00:02Z")); await b; });
    await act(async () => { resolvers[0]!(row("A", "2026-12-02T00:00:01Z")); await a; });
    expect(useAppStore.getState().papers[0]?.title).toBe("B");
    expect(useAppStore.getState().selectedPaper?.title).toBe("B");
  });

  it("restores the cleared selection when its delete is rejected, unless the user picked another (#1079)", async () => {
    const resolvers: Array<(r: { error: unknown }) => void> = [];
    mockSupabaseClient.from.mockImplementation(
      () =>
        ({
          delete: () => {
            const pending = new Promise<{ error: unknown }>((resolve) => resolvers.push(resolve));
            const chain: Record<string, unknown> = {};
            chain.eq = vi.fn(() => chain);
            chain.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => pending.then(res, rej);
            return chain;
          },
        }) as never,
    );
    const other = { ...paper, id: "paper-2", title: "Other" } as Paper;
    useAppStore.setState({ papers: [paper, other], selectedPaper: paper });
    const { result } = renderHook(() => usePapers("user-1"));

    let first!: Promise<boolean>;
    act(() => { first = result.current.deletePaper("paper-1"); });
    expect(useAppStore.getState().selectedPaper).toBeNull();
    await act(async () => { resolvers[0]!({ error: { message: "nope" } }); await first; });
    expect(useAppStore.getState().selectedPaper?.id).toBe("paper-1");

    let second!: Promise<boolean>;
    act(() => { second = result.current.deletePaper("paper-1"); });
    act(() => { useAppStore.getState().setSelectedPaper(other); });
    await act(async () => { resolvers[1]!({ error: { message: "nope" } }); await second; });
    expect(useAppStore.getState().selectedPaper?.id).toBe("paper-2");
    expect(useAppStore.getState().papers.map((p) => p.id).sort()).toEqual(["paper-1", "paper-2"]);
  });
});

describe("Today completion receipts", () => {
  const task: Task = {
    id: "today-task", user_id: "user-1", title: "A planned task",
    priority: "medium", completed: false, due_date: "2026-06-09",
    created_at: "2026-06-08T09:00:00Z", updated_at: "2026-06-08T09:00:00Z",
  };
  function startPlan() {
    localStorage.clear();
    useShellStore.setState({ user: null });
    useShellStore.setState({ user: { id: "user-1" } as UserProfile });
    useTodayPlanStore.getState().pin(task.id);
    useAppStore.setState({ tasks: [task], tasksLoading: false, selectedTask: task });
  }
  const history = () => resolveCompletedToday(useAppStore.getState().tasks, useTodayPlanStore.getState());

  it("does not credit a Monday completion whose successful reply arrives Tuesday", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date(2026, 5, 8, 23, 59));
      startPlan();
      const release = heldUpdates();
      const { result } = renderHook(() => useTasks("user-1", { owner: false }));
      let completion!: Promise<boolean>;
      act(() => { completion = result.current.completeTask(task.id); });
      expect(useAppStore.getState().tasks[0]?.completed).toBe(true);
      vi.setSystemTime(new Date(2026, 5, 9, 8));
      await act(async () => { release[0]!({ data: [{ id: task.id }], error: null }); expect(await completion).toBe(true); });
      expect(useAppStore.getState().tasks[0]?.completed).toBe(true);
      expect(history()).toEqual([]);
      useTodayPlanStore.getState().setOwner(undefined);
      useTodayPlanStore.getState().setOwner("user-1");
      expect(history()).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the new completion receipt when an older Reopen success arrives last", async () => {
    startPlan();
    const initial = { ...task, completed: true };
    useAppStore.setState({ tasks: [initial], selectedTask: initial });
    useTodayPlanStore.getState().recordCompletion(initial, true, todayKey());
    expect(history().map(({ id }) => id)).toEqual([task.id]);
    const release = heldUpdates();
    const { result } = renderHook(() => useTasks("user-1", { owner: false }));
    let reopen!: Promise<boolean>, complete!: Promise<boolean>;
    act(() => { reopen = result.current.completeTask(task.id); });
    expect(useAppStore.getState().tasks[0]?.completed).toBe(false);
    act(() => { complete = result.current.completeTask(task.id); });
    expect(release).toHaveLength(2);
    const success = { data: [{ id: task.id }], error: null };
    await act(async () => { release[1]!(success); expect(await complete).toBe(true); });
    await act(async () => { release[0]!(success); expect(await reopen).toBe(true); });
    expect(useAppStore.getState().tasks[0]?.completed).toBe(true);
    expect(history().map(({ id }) => id)).toEqual([task.id]);
    useTodayPlanStore.getState().setOwner(undefined);
    useTodayPlanStore.getState().setOwner("user-1");
    expect(history().map(({ id }) => id)).toEqual([task.id]);
  });
});
