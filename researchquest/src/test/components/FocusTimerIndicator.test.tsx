import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import FocusTimerIndicator from "../../components/focus/FocusTimerIndicator";
import { bindFocusAccount, FOCUS_LEASE_STORAGE_KEY, FOCUS_TIMER_STORAGE_KEY } from "../../components/focus/focusUtils";
import { useFocusTimerStore, initialFocusTimerData } from "../../store/focusTimerStore";
import { useShellStore } from "../../store/shellStore";
import { useTasksStore } from "../../store/tasksStore";

vi.mock("../../utils/alerts", () => ({ warmupAudio: vi.fn() }));

const target = { type: "task" as const, id: "t" };
function start() {
  useFocusTimerStore.getState().start({ selectedTarget: target, sessionLength: 1500 });
}

describe("Focus timer indicator", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    bindFocusAccount("alice");
    useShellStore.setState({ user: { id: "alice" } as never });
    useFocusTimerStore.setState(initialFocusTimerData);
    useTasksStore.setState({ tasks: [{ id: "t", title: "Read the paper" } as never] });
  });
  afterEach(() => {
    vi.useRealTimers();
    bindFocusAccount(undefined);
    localStorage.clear();
  });

  it("only appears for an active run, mirrors deadline and pause/resume", () => {
    render(<FocusTimerIndicator />);
    expect(screen.queryByRole("region")).toBeNull();
    act(start);
    expect(screen.getByText("Read the paper")).toBeVisible();
    act(() => vi.advanceTimersByTime(3_000));
    expect(screen.getByLabelText("Time remaining")).toHaveTextContent("24:57");
    fireEvent.click(screen.getByRole("button", { name: "Pause focus" }));
    act(() => vi.advanceTimersByTime(5_000));
    expect(screen.getByLabelText("Time remaining")).toHaveTextContent("24:57");
    expect(useFocusTimerStore.getState().selectedTarget).toBe(target);
    fireEvent.click(screen.getByRole("button", { name: "Continue focus" }));
    act(() => vi.advanceTimersByTime(2_000));
    expect(screen.getByLabelText("Time remaining")).toHaveTextContent("24:55");
    act(() => useFocusTimerStore.getState().resetRun());
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("blocks a follower and rechecks the lease at click time", () => {
    start();
    render(<FocusTimerIndicator />);
    const button = screen.getByRole("button", { name: "Pause focus" });
    localStorage.setItem(FOCUS_LEASE_STORAGE_KEY, JSON.stringify({ tabId: "another-tab", at: Date.now(), runId: useFocusTimerStore.getState().runId }));
    fireEvent.click(button);
    expect(useFocusTimerStore.getState().status).toBe("running");
    act(() => vi.advanceTimersByTime(500));
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText("Running in another tab")).toBeVisible();
  });

  it("does not expose or mutate a foreign owner or stale run", () => {
    start();
    render(<FocusTimerIndicator />);
    const button = screen.getByRole("button", { name: "Pause focus" });
    const old = JSON.parse(localStorage.getItem(FOCUS_TIMER_STORAGE_KEY)!);
    localStorage.setItem(FOCUS_TIMER_STORAGE_KEY, JSON.stringify({ ...old, state: { ...old.state, ownerId: "bob" } }));
    fireEvent.click(button);
    expect(useFocusTimerStore.getState().status).toBe("running");
    act(() => vi.advanceTimersByTime(500));
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("respects hide seconds, blocks expired runs and cannot resume an unavailable target", () => {
    start();
    useFocusTimerStore.setState({ hideSeconds: true });
    render(<FocusTimerIndicator />);
    expect(screen.getByLabelText("Time remaining")).toHaveTextContent("25 min");
    act(() => useFocusTimerStore.getState().pause());
    act(() => useTasksStore.setState({ tasks: [] }));
    expect(screen.getByRole("button", { name: "Continue focus" })).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(screen.getByRole("button", { name: "Continue focus" }));
    expect(useFocusTimerStore.getState().status).toBe("paused");
    act(() => useFocusTimerStore.getState().resume());
    act(() => vi.advanceTimersByTime(1_500_000));
    expect(screen.getByRole("button", { name: "Pause focus" })).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(screen.getByRole("button", { name: "Pause focus" }));
    expect(useFocusTimerStore.getState().status).toBe("running");
  });
});
