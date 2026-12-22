import { describe, it, expect, beforeEach, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useTasks } from "../../hooks/useTasks";
import { supabase } from "../../lib/supabase";
import { useAppStore } from "../../store/appStore";

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
  },
}));

vi.mock("../../utils/gamification", () => ({
  awardXP: vi.fn().mockResolvedValue(true),
  XP_REWARDS: {
    CREATE_TASK: 10,
    COMPLETE_TASK: 20,
  },
}));

describe("useTasks realtime subscription", () => {
  const userId = "test-user-id";
  const channelOn = vi.fn().mockReturnThis();
  const channelSubscribe = vi.fn().mockReturnThis();
  const channelUnsubscribe = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({
      tasks: [],
      tasksLoading: false,
    });

    vi.mocked(supabase.from).mockReturnValue({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          order: vi.fn().mockResolvedValue({ data: [], error: null }),
        }),
      }),
    } as any);

    vi.mocked(supabase.channel).mockReturnValue({
      on: channelOn,
      subscribe: channelSubscribe,
      unsubscribe: channelUnsubscribe,
    } as any);
  });

  it("creates only one realtime channel when multiple hooks mount", async () => {
    const first = renderHook(() => useTasks(userId));
    const second = renderHook(() => useTasks(userId));

    await act(async () => {
      await Promise.resolve();
    });

    expect(supabase.channel).toHaveBeenCalledTimes(1);
    expect(supabase.channel).toHaveBeenCalledWith(`tasks_realtime_${userId}`, {
      config: { postgres_changes_options: { wait: true } },
    });
    expect(channelOn).toHaveBeenCalledTimes(1);
    expect(channelSubscribe).toHaveBeenCalledTimes(1);

    first.unmount();
    expect(channelUnsubscribe).not.toHaveBeenCalled();

    second.unmount();
    expect(channelUnsubscribe).toHaveBeenCalledTimes(1);
  });

  it("rereads tasks once after the channel drops and rejoins", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const missed = { id: "missed", user_id: userId, title: "Created during the gap", completed: false,
      created_at: "2026-09-23T12:00:00Z", updated_at: "2026-09-23T12:00:00Z" };
    let rows: unknown[] = [];
    const order = vi.fn(async () => ({ data: rows, error: null }));
    vi.mocked(supabase.from).mockReturnValue({ select: () => ({ eq: () => ({ order }) }) } as never);
    const hook = renderHook(() => useTasks(userId));
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    const status = channelSubscribe.mock.calls[0]![0] as (status: string) => void;

    // The first join is not a gap.
    await act(async () => { status("SUBSCRIBED"); await vi.advanceTimersByTimeAsync(1_000); });
    expect(order).toHaveBeenCalledTimes(1);

    rows = [missed];
    await act(async () => {
      for (const next of ["CHANNEL_ERROR", "SUBSCRIBED", "TIMED_OUT", "SUBSCRIBED"]) status(next);
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(order).toHaveBeenCalledTimes(2);
    expect(useAppStore.getState().tasks.map(({ id }) => id)).toEqual(["missed"]);
    hook.unmount();
    vi.useRealTimers();
  });

  it("keeps changes that arrive while the reread is in flight", async () => {
    const task = (id: string, updated_at: string, title = id) => ({ id, user_id: userId, title,
      completed: false, created_at: "2026-09-23T12:00:00Z", updated_at });
    let finish: (value: unknown) => void = () => {};
    const order = vi.fn().mockResolvedValueOnce({ data: [], error: null })
      .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    vi.mocked(supabase.from).mockReturnValue({ select: () => ({ eq: () => ({ order }) }) } as never);
    const hook = renderHook(() => useTasks(userId));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    const handler = channelOn.mock.calls[0]![2];
    act(() => useAppStore.setState({ tasks: [
      task("edited", "2026-09-23T12:00:00Z"), task("deleted", "2026-09-23T12:00:00Z"),
    ] as never }));

    await act(async () => { void hook.result.current.refreshTasks(); await new Promise((resolve) => setTimeout(resolve, 0)); });
    act(() => {
      handler({ eventType: "UPDATE", old: {}, new: task("edited", "2026-09-24T12:00:00Z", "Newer") });
      handler({ eventType: "DELETE", old: { id: "deleted" }, new: {} });
      handler({ eventType: "INSERT", old: {}, new: task("created", "2026-09-24T12:00:00Z") });
    });
    await act(async () => {
      finish({ data: [task("edited", "2026-09-23T12:00:00Z"), task("deleted", "2026-09-23T12:00:00Z")], error: null });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(useAppStore.getState().tasks.map(({ title }) => title).sort()).toEqual(["Newer", "created"]);
    hook.unmount();
  });

  it("does not duplicate a task when realtime INSERT echoes an existing id", async () => {
    const hook = renderHook(() => useTasks(userId));
    await act(async () => {
      await Promise.resolve();
    });

    const handler = channelOn.mock.calls[0][2] as (payload: {
      eventType: string;
      new: Record<string, unknown>;
      old: Record<string, unknown>;
    }) => void;

    const task = {
      id: "task-dup",
      user_id: userId,
      title: "Review demo workspace flow",
      completed: false,
      created_at: "2026-09-23T12:00:00.000Z",
      updated_at: "2026-09-23T12:00:00.000Z",
    };
    useAppStore.setState({ tasks: [task as never] });

    act(() => {
      handler({ eventType: "INSERT", new: task, old: {} });
      handler({ eventType: "INSERT", new: task, old: {} });
    });

    expect(
      useAppStore.getState().tasks.filter((item) => item.id === "task-dup"),
    ).toHaveLength(1);
    hook.unmount();
  });
  it("updates checklist rows from the sole task realtime subscription", async () => {
    const hook = renderHook(() => useTasks(userId));
    await act(async () => { await Promise.resolve(); });
    const handler = channelOn.mock.calls[0][2];
    const original = { id: "task-1", user_id: userId, title: "Review", priority: "medium" as const,
      completed: false, created_at: "2026-09-23T12:00:00Z", updated_at: "2026-09-23T12:00:00Z" };
    act(() => {
      useAppStore.setState({ tasks: [original] });
      handler({
        eventType: "UPDATE", old: original,
        new: { ...original, subtasks: [{ id: "step-1", title: "Read methods", done: true }] },
      });
    });
    expect(hook.result.current.tasks[0].subtasks).toEqual([{ id: "step-1", title: "Read methods", done: true }]);
    expect(hook.result.current.tasks[0].completed).toBe(false);
    hook.unmount();
  });
});
