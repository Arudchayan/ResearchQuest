import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FocusWorkspace } from "../../components/focus/FocusWorkspace";
import { initialFocusTimerData, useFocusTimerStore } from "../../store/focusTimerStore";
import { useShellStore } from "../../store/shellStore";

vi.mock("../../lib/supabase", () => ({ supabase: {} }));
vi.mock("../../hooks/useNotes", () => ({
  useNotes: () => ({
    notes: [{ id: "n1", title: "Methods", markdown_body: "", tags: [], updated_at: "2026-01-01" }],
    loading: false,
  }),
}));
vi.mock("../../hooks/usePapers", () => ({ usePapers: () => ({ papers: [], loading: false }) }));
vi.mock("../../hooks/useTasks", () => ({ useTasks: () => ({ tasks: [], loading: false }) }));

const timer = () => useFocusTimerStore.getState();
const repeat = () => screen.getByRole("button", { name: /^Repeat last:/ });

describe("repeat the last Focus session (#1215)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    useFocusTimerStore.setState(initialFocusTimerData);
  });

  it("stages the completed target and length without starting", () => {
    timer().start({ selectedTarget: { type: "note", id: "n1" }, sessionLength: 1500, nowMs: 0 });
    timer().completeRun();
    timer().selectTarget({ type: "freeform", id: "freeform", title: "Other" });
    timer().setSessionLength(900);
    render(<FocusWorkspace userId="user-123" />);

    expect(repeat()).toHaveTextContent("Repeat last: Methods · 25 min");
    fireEvent.click(repeat());

    expect(timer()).toMatchObject({
      status: "idle", sessionLength: 1500, selectedTarget: { type: "note", id: "n1" },
    });
    expect(screen.queryByRole("button", { name: /^Repeat last:/ })).toBeNull();
  });

  it("asks before using only the length when the target is gone", () => {
    act(() => useFocusTimerStore.setState({
      lastRun: { target: { type: "note", id: "deleted" }, sessionLength: 2700 },
    }));
    render(<FocusWorkspace userId="user-123" />);

    fireEvent.click(repeat());
    expect(timer().sessionLength).toBe(1500);
    fireEvent.click(screen.getByRole("button", { name: "Set 45 min" }));

    expect(timer()).toMatchObject({ status: "idle", sessionLength: 2700, selectedTarget: null });
  });
});

describe("hide countdown seconds (#1216)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    useFocusTimerStore.setState(initialFocusTimerData);
  });

  it("shows whole minutes and the end time while live, without moving the deadline", () => {
    timer().start({ selectedTarget: { type: "note", id: "n1" }, sessionLength: 1500 });
    const { deadlineMs } = timer();
    render(<FocusWorkspace userId="user-123" />);
    const toggle = screen.getByRole("button", { name: "Hide seconds", hidden: true });

    fireEvent.click(toggle);
    expect(screen.getByText("25 min", { selector: "div" })).toBeInTheDocument();
    expect(screen.getByText(/^Ends at /)).toBeInTheDocument();
    expect(screen.queryByText("25:00")).toBeNull();

    fireEvent.click(toggle);
    expect(screen.getByText(/^(25:00|24:59)$/)).toBeInTheDocument();
    expect(timer().deadlineMs).toBe(deadlineMs);
    act(() => timer().resetRun());
  });
});

describe("daily Focus target (#1218)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    useFocusTimerStore.setState(initialFocusTimerData);
    useShellStore.getState().setFocusSessionSecondsToday(25 * 60);
  });

  it("shows the minutes left, and clearing the target hides them only", () => {
    render(<FocusWorkspace userId="user-123" />);
    const input = screen.getByLabelText("Daily target (minutes)");

    fireEvent.change(input, { target: { value: "60" } });
    expect(screen.getByText("35 of 60 min left today")).toBeInTheDocument();
    fireEvent.change(input, { target: { value: "20" } });
    expect(screen.getByText("Daily target of 20 min met")).toBeInTheDocument();

    fireEvent.change(input, { target: { value: "" } });
    expect(screen.queryByText(/left today|Daily target of/)).toBeNull();
    expect(useShellStore.getState().focusSessionSecondsToday).toBe(1500);
  });
});
