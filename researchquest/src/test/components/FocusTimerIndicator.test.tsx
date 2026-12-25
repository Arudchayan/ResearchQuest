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

  it("rejects a same-run paused clock changed in storage before its event", () => {
    start();
    useFocusTimerStore.getState().pause();
    render(<FocusTimerIndicator />);
    const button = screen.getByRole("button", { name: "Continue focus" });
    const saved = JSON.parse(localStorage.getItem(FOCUS_TIMER_STORAGE_KEY)!);
    const fresh = JSON.stringify({ ...saved, state: { ...saved.state, remainingSec: 50, pausedAtMs: saved.state.pausedAtMs + 1000 } });
    localStorage.setItem(FOCUS_TIMER_STORAGE_KEY, fresh);
    fireEvent.click(button);
    expect(localStorage.getItem(FOCUS_TIMER_STORAGE_KEY)).toBe(fresh);
    expect(useFocusTimerStore.getState().status).toBe("paused");
    expect(localStorage.getItem(FOCUS_LEASE_STORAGE_KEY)).toBeNull();
    act(() => { void useFocusTimerStore.persist.rehydrate(); });
    expect(screen.getByLabelText("Time remaining")).toHaveTextContent("0:50");
    fireEvent.click(screen.getByRole("button", { name: "Continue focus" }));
    expect(useFocusTimerStore.getState().remainingSec).toBe(50);
  });

  it("never resurrects a removed timer record before a storage event", () => {
    start();
    useFocusTimerStore.getState().pause();
    render(<FocusTimerIndicator />);
    const button = screen.getByRole("button", { name: "Continue focus" });
    localStorage.removeItem(FOCUS_TIMER_STORAGE_KEY);
    fireEvent.click(button);
    expect(localStorage.getItem(FOCUS_TIMER_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(FOCUS_LEASE_STORAGE_KEY)).toBeNull();
    act(() => vi.advanceTimersByTime(500));
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("rejects stale running deadline and malformed readable records", () => {
    start();
    render(<FocusTimerIndicator />);
    const button = screen.getByRole("button", { name: "Pause focus" });
    const old = JSON.parse(localStorage.getItem(FOCUS_TIMER_STORAGE_KEY)!);
    const fresh = JSON.stringify({ ...old, state: { ...old.state, deadlineMs: old.state.deadlineMs - 1000, endsAt: old.state.endsAt - 1000 } });
    localStorage.setItem(FOCUS_TIMER_STORAGE_KEY, fresh);
    fireEvent.click(button);
    expect(localStorage.getItem(FOCUS_TIMER_STORAGE_KEY)).toBe(fresh);
    localStorage.setItem(FOCUS_TIMER_STORAGE_KEY, "{bad");
    fireEvent.click(button);
    expect(localStorage.getItem(FOCUS_TIMER_STORAGE_KEY)).toBe("{bad");
  });

  it("distinguishes an unavailable read from a successful missing record", () => {
    start();
    useFocusTimerStore.getState().pause();
    const getItem = Storage.prototype.getItem;
    const spy = vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (this: Storage, key: string) {
      if (key === FOCUS_TIMER_STORAGE_KEY) throw new DOMException("blocked read", "SecurityError");
      return getItem.call(this, key);
    });
    try {
      render(<FocusTimerIndicator />);
      expect(screen.getByRole("button", { name: "Continue focus" })).toBeEnabled();
      fireEvent.click(screen.getByRole("button", { name: "Continue focus" }));
      expect(useFocusTimerStore.getState().status).toBe("running");
    } finally { spy.mockRestore(); }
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
