import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useTasks } from "../../hooks/useTasks";
import { useAppStore } from "../../store/appStore";
import { mockSupabaseClient } from "../mocks/supabase";
import { useTodayPlanStore } from "../../store/todayPlanStore";
import type { Task } from "../../types/database";

vi.mock("sonner", () => ({
  toast: {
    error: vi.fn(),
    success: vi.fn(),
  },
}));

vi.mock("../../utils/gamification", () => ({
  awardXP: vi.fn().mockResolvedValue(undefined),
  notifyGamificationResult: vi.fn(),
  XP_REWARDS: {
    CREATE_TASK: 10,
    COMPLETE_TASK: 20,
  },
}));

describe("useTasks", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({ tasks: [], tasksLoading: false });

    const insert = vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({
        single: vi.fn().mockResolvedValue({
          data: {
            id: "task-1",
            user_id: "test-user-id",
            title: "New task",
            completed: false,
            priority: "medium",
          },
          error: null,
        }),
      }),
    });

    mockSupabaseClient.from.mockImplementation((table: string) => {
      if (table === "tasks") {
        return {
          insert,
        };
      }

      return {};
    });
  });

  it("preserves a four-digit due year in the Task create payload", async () => {
    const { result } = renderHook(() => useTasks("test-user-id"));
    await act(async () => {
      await result.current.createTask({ title: "Leap day", due_date: "0004-02-29" });
    });
    expect(mockSupabaseClient.from.mock.results[0]?.value.insert)
      .toHaveBeenCalledWith(expect.objectContaining({ due_date: "0004-02-29" }));
  });

  it("markTaskDone leaves an already completed task alone instead of reopening it", async () => {
    const { result } = renderHook(() => useTasks("test-user-id"));
    await act(async () => {
      await Promise.resolve();
    });
    useAppStore.setState({
      tasks: [{ id: "task-done", user_id: "test-user-id", title: "Done", completed: true } as Task],
    });
    const calls = mockSupabaseClient.from.mock.calls.length;
    let first = false;
    let second = false;
    await act(async () => {
      first = await result.current.markTaskDone("task-done");
      second = await result.current.markTaskDone("task-done");
    });
    expect([first, second]).toEqual([true, true]);
    expect(mockSupabaseClient.from.mock.calls.length).toBe(calls);
    expect(useAppStore.getState().tasks[0]?.completed).toBe(true);
    await act(async () => {
      expect(await result.current.markTaskDone("missing")).toBe(false);
    });
  });

  it("records one Today receipt for a new Focus completion, including after rehydration", async () => {
    const owner = "focus-receipt-user";
    const task = { id: "focus-receipt-task", user_id: owner, title: "Pinned focus task", completed: false } as Task;
    const update = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({ eq: vi.fn().mockReturnValue({
        select: vi.fn().mockResolvedValue({ data: [{ id: task.id, updated_at: "2026-12-22T10:00:00Z" }], error: null }),
      }) }),
    });
    mockSupabaseClient.from.mockImplementation((table: string) => table === "tasks" ? { update } : {});
    const previousUser = useAppStore.getState().user;
    useAppStore.setState({ user: { id: owner } as NonNullable<typeof previousUser>, tasks: [task] });
    const { result } = renderHook(() => useTasks(owner));
    try {
      useTodayPlanStore.getState().setOwner(owner);
      useTodayPlanStore.getState().pin(task.id);
      await act(async () => {
        expect(await result.current.markTaskDone(task.id)).toBe(true);
        expect(await result.current.markTaskDone(task.id)).toBe(true);
      });
      expect(update).toHaveBeenCalledTimes(1);
      expect(useTodayPlanStore.getState().completedIds).toEqual([task.id]);
      useTodayPlanStore.getState().setOwner(undefined);
      useTodayPlanStore.getState().setOwner(owner);
      expect(useTodayPlanStore.getState().completedIds).toEqual([task.id]);
    } finally {
      useAppStore.setState({ user: previousUser });
      for (const key of Object.keys(localStorage)) if (key.includes(owner)) localStorage.removeItem(key);
    }
  });

  it("keeps canonical tasks when an unmounted consumer has no user ID", async () => {
    const canonicalTask: Task = {
      id: "canonical-task",
      user_id: "test-user-id",
      title: "Canonical task",
      description: null,
      priority: "medium",
      due_date: null,
      completed: false,
      category: null,
      project_id: null,
      created_at: "2026-04-26T00:00:00Z",
      updated_at: "2026-04-26T00:00:00Z",
    };
    useAppStore.setState({ tasks: [canonicalTask], tasksLoading: false });

    const { result } = renderHook(() =>
      useTasks(undefined),
    );

    expect(result.current.tasks).toEqual([canonicalTask]);
    expect(result.current.loading).toBe(false);

    await act(async () => {
      await Promise.resolve();
    });

    expect(useAppStore.getState().tasks).toEqual([canonicalTask]);
    expect(mockSupabaseClient.from).not.toHaveBeenCalled();
  });
});
