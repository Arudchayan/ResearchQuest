import { act, renderHook, waitFor } from "@testing-library/react";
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

describe("useTasks performance", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({ tasks: [], tasksLoading: false });

    const fetchSelect = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        order: vi.fn().mockResolvedValue({ data: [], error: null }),
      }),
    });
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
          select: fetchSelect,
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
    const select = vi.fn().mockReturnValue({ eq: vi.fn().mockReturnValue({
      order: vi.fn().mockResolvedValue({ data: [task], error: null }),
    }) });
    const update = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({ eq: vi.fn().mockReturnValue({
        select: vi.fn().mockResolvedValue({ data: [{ id: task.id, updated_at: "2026-12-22T10:00:00Z" }], error: null }),
      }) }),
    });
    mockSupabaseClient.from.mockImplementation((table: string) => table === "tasks" ? { select, update } : {});
    const previousUser = useAppStore.getState().user;
    useAppStore.setState({ user: { id: owner } as NonNullable<typeof previousUser> });
    const { result } = renderHook(() => useTasks(owner));
    try {
      await waitFor(() => expect(useAppStore.getState().tasks[0]?.id).toBe(task.id));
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

  it("does not refetch the full task list after a successful create", async () => {
    const { result } = renderHook(() => useTasks("test-user-id"));

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(
      mockSupabaseClient.from.mock.results[0]?.value.select,
    ).toHaveBeenCalledTimes(1);

    await act(async () => {
      await result.current.createTask({ title: "New task" });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(
      mockSupabaseClient.from.mock.results[0]?.value.select,
    ).toHaveBeenCalledTimes(1);
  });

  it("refetches tasks when retryDataSync is called after a failure", async () => {
    let response: { data: Task[] | null; error: { message: string } | null } = {
      data: null,
      error: { message: "tasks down" },
    };
    const order = vi.fn().mockImplementation(() => Promise.resolve(response));
    const eq = vi.fn().mockReturnValue({ order });
    const select = vi.fn().mockReturnValue({ eq });

    mockSupabaseClient.from.mockImplementation((table: string) =>
      table === "tasks" ? { select } : {},
    );
    useAppStore.getState().clearDataSyncError("tasks");

    const { result } = renderHook(() => useTasks("test-user-id"));

    await waitFor(() => {
      expect(useAppStore.getState().dataSyncErrors.tasks).not.toBeNull();
    });

    const recoveredTask: Task = {
      id: "task-recovered",
      user_id: "test-user-id",
      title: "Recovered task",
      description: null,
      priority: "medium",
      due_date: null,
      completed: false,
      category: null,
      project_id: null,
      created_at: "2026-04-26T00:00:00Z",
      updated_at: "2026-04-26T00:00:00Z",
    };
    response = { data: [recoveredTask], error: null };

    act(() => {
      useAppStore.getState().retryDataSync("tasks");
    });

    await waitFor(() => {
      expect(result.current.tasks).toEqual([recoveredTask]);
    });
    expect(useAppStore.getState().dataSyncErrors.tasks).toBeNull();
  });

  it("retries a throttled read and keeps visible rows with a stale notice when it stays throttled", async () => {
    vi.useFakeTimers();
    try {
      const visible = {
        id: "task-visible",
        user_id: "rate-limit-user",
        title: "Already loaded",
        completed: false,
        priority: "medium",
        created_at: "2026-04-26T00:00:00Z",
        updated_at: "2026-04-26T00:00:00Z",
      } as Task;
      useAppStore.setState({ tasks: [visible] });
      useAppStore.getState().clearDataSyncError("tasks");
      const order = vi
        .fn()
        .mockResolvedValue({ data: null, error: { message: "Rate limit exceeded" } });
      const select = vi.fn().mockReturnValue({ eq: vi.fn().mockReturnValue({ order }) });
      mockSupabaseClient.from.mockImplementation((table: string) =>
        table === "tasks" ? { select } : {},
      );

      renderHook(() => useTasks("rate-limit-user"));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_000);
      });

      expect(order).toHaveBeenCalledTimes(3);
      expect(useAppStore.getState().tasks).toEqual([visible]);
      expect(useAppStore.getState().dataSyncErrors.tasks?.message).toMatch(/may be out of date/);
    } finally {
      vi.useRealTimers();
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
      useTasks(undefined, { owner: false }),
    );

    expect(result.current.tasks).toEqual([canonicalTask]);
    expect(result.current.loading).toBe(false);

    await act(async () => {
      await Promise.resolve();
    });

    expect(useAppStore.getState().tasks).toEqual([canonicalTask]);
    expect(mockSupabaseClient.from).not.toHaveBeenCalled();
  });

  it("lets the App owner handle retry while consumers share its task lifecycle", async () => {
    const recoveredTask: Task = {
      id: "owner-task",
      user_id: "test-user-id",
      title: "Owner task",
      description: null,
      priority: "medium",
      due_date: null,
      completed: false,
      category: null,
      project_id: null,
      created_at: "2026-04-26T00:00:00Z",
      updated_at: "2026-04-26T00:00:00Z",
    };
    let response: { data: Task[] | null; error: { message: string } | null } = {
      data: [],
      error: null,
    };
    const order = vi.fn().mockImplementation(() => Promise.resolve(response));
    const eq = vi.fn().mockReturnValue({ order });
    const select = vi.fn().mockReturnValue({ eq });
    mockSupabaseClient.from.mockImplementation((table: string) =>
      table === "tasks" ? { select } : {},
    );

    const owner = renderHook(() => useTasks("test-user-id", { owner: true }));
    const consumer = renderHook(() =>
      useTasks("test-user-id", { owner: false }),
    );

    await waitFor(() => {
      expect(owner.result.current.loading).toBe(false);
    });
    expect(order).toHaveBeenCalledTimes(1);
    expect(mockSupabaseClient.channel).toHaveBeenCalledTimes(1);

    response = { data: [recoveredTask], error: null };
    act(() => {
      useAppStore.getState().retryDataSync("tasks");
    });

    await waitFor(() => {
      expect(consumer.result.current.tasks).toEqual([recoveredTask]);
    });
    expect(order).toHaveBeenCalledTimes(2);
    expect(mockSupabaseClient.channel).toHaveBeenCalledTimes(1);
  });
});
