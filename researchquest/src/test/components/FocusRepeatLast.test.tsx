import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FocusWorkspace } from "../../components/focus/FocusWorkspace";
import { initialFocusTimerData, useFocusTimerStore } from "../../store/focusTimerStore";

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
