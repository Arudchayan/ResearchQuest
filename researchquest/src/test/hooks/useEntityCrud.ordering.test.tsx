import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useNotes } from "../../hooks/useNotes";
import { usePapers } from "../../hooks/usePapers";
import { useTasks } from "../../hooks/useTasks";
import { resolveCompletedToday, useTodayPlanStore } from "../../store/todayPlanStore";
import { todayKey } from "../../utils/time";
import { useAppStore } from "../../store/appStore";
import { useShellStore } from "../../store/shellStore";
import { resetSaves } from "../../lib/rowSaves";
import { createDatabase, holdRequests, installDatabase, REJECTED, type Database, type Reply } from "../mocks/database";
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

let database: Database;
/** Updates wait here until the test answers them. */
let held: ReturnType<typeof holdRequests>;
const answer = (reply?: Reply) => act(async () => { held.shift()!(reply); });

function useStored(tables: Record<string, object[]>) {
  resetSaves();
  localStorage.clear();
  database = createDatabase(tables);
  installDatabase(database);
  held = holdRequests(database, ({ kind }) => kind === "update");
}

describe("overlapping saves to one record", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useStored({ notes: [note], papers: [paper] });
    useAppStore.setState({
      notes: [note], notesLoading: false, selectedNote: note,
      papers: [paper], papersLoading: false, selectedPaper: paper,
    });
  });

  /** Two edits in a row, the second made while the first is still out. */
  async function editTwice(first: Partial<Note>, second: Partial<Note>) {
    const { result } = renderHook(() => useNotes("user-1"));
    let saves!: Promise<boolean>[];
    await act(async () => { saves = [first, second].map((edit) => result.current.updateNote("note-1", edit)); });
    // The second waits for the revision the first one returns.
    expect(held).toHaveLength(1);
    return saves;
  }
  const shown = () => [useAppStore.getState().notes[0], useAppStore.getState().selectedNote];

  it("keeps the newer edit in list and selection when the older one is refused", async () => {
    const saves = await editTwice({ title: "A" }, { title: "B" });
    await answer(REJECTED);
    for (const row of shown()) expect(row?.title).toBe("B");
    await answer();
    expect(await Promise.all(saves)).toEqual([false, true]);
    for (const row of shown()) expect(row?.title).toBe("B");
    expect(database.row("notes", "note-1")?.title).toBe("B");
  });

  it("reverts only the refused save's own fields when a newer save touched others", async () => {
    await editTwice({ title: "A" }, { markdown_body: "Body B" });
    await answer(REJECTED);
    for (const row of shown()) expect(row).toMatchObject({ title: "Draft", markdown_body: "Body B" });
    await answer();
    for (const row of shown()) expect(row).toMatchObject({ title: "Draft", markdown_body: "Body B" });
  });

  it("goes back to the stored title when both are refused", async () => {
    await editTwice({ title: "A" }, { title: "B" });
    await answer(REJECTED);
    await answer(REJECTED);
    for (const row of shown()) expect(row).toEqual(note);
  });

  it("sends a repeated value again when the save that first carried it is refused", async () => {
    const saves = await editTwice({ title: "A" }, { title: "A" });
    await answer(REJECTED);
    await answer();
    expect(await Promise.all(saves)).toEqual([false, true]);
    expect(database.row("notes", "note-1")?.title).toBe("A");
  });

  it("goes back to the older saved write when the newer one is refused", async () => {
    await editTwice({ title: "A" }, { title: "B" });
    await answer();
    for (const row of shown()) expect(row?.title).toBe("B");
    await answer(REJECTED);
    for (const row of shown()) expect(row?.title).toBe("A");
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
  const start = () => { startPlan(); useStored({ tasks: [task] }); };
  const history = () => resolveCompletedToday(useAppStore.getState().tasks, useTodayPlanStore.getState());

  it("does not credit a Monday completion whose successful reply arrives Tuesday", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date(2026, 5, 8, 23, 59));
      start();
      useTodayPlanStore.getState().pin(task.id);
      const { result } = renderHook(() => useTasks("user-1", { owner: false }));
      let completion!: Promise<boolean>;
      await act(async () => { completion = result.current.completeTask(task.id); });
      expect(useAppStore.getState().tasks[0]?.completed).toBe(true);
      vi.setSystemTime(new Date(2026, 5, 9, 8));
      await answer();
      expect(await completion).toBe(true);
      expect(useAppStore.getState().tasks[0]?.completed).toBe(true);
      expect(history()).toEqual([]);
      useTodayPlanStore.getState().setOwner(undefined);
      useTodayPlanStore.getState().setOwner("user-1");
      expect(history()).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("ends with a completion receipt when a task is reopened and completed again", async () => {
    start();
    const initial = { ...task, completed: true };
    Object.assign(database.row("tasks", task.id)!, { completed: true });
    useAppStore.setState({ tasks: [initial], selectedTask: initial });
    useTodayPlanStore.getState().recordCompletion(initial, true, todayKey());
    const { result } = renderHook(() => useTasks("user-1", { owner: false }));
    let saves!: Promise<boolean>[];
    await act(async () => { saves = [result.current.completeTask(task.id), result.current.completeTask(task.id)]; });
    await answer();
    await answer();
    expect(await Promise.all(saves)).toEqual([true, true]);
    expect(useAppStore.getState().tasks[0]?.completed).toBe(true);
    expect(history().map(({ id }) => id)).toEqual([task.id]);
    useTodayPlanStore.getState().setOwner(undefined);
    useTodayPlanStore.getState().setOwner("user-1");
    expect(history().map(({ id }) => id)).toEqual([task.id]);
  });
});
