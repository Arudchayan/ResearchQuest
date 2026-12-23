import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FocusWorkspace } from "../../components/focus/FocusWorkspace";
import { useShellStore } from "../../store/shellStore";
import { useTodayPlanStore } from "../../store/todayPlanStore";

const papers = vi.hoisted(() => ({ loading: true }));
vi.mock("../../lib/supabase", () => ({ supabase: {} }));
vi.mock("../../hooks/useNotes", () => ({ useNotes: () => ({ notes: [], loading: false }) }));
vi.mock("../../hooks/usePapers", () => ({ usePapers: () => ({ papers: [], loading: papers.loading }) }));
vi.mock("../../hooks/useTasks", () => ({
  useTasks: () => ({ tasks: [{ id: "t1", title: "Alpha", completed: false }], loading: false }),
}));

const group = (name: RegExp) => screen.getByRole("button", { name }).parentElement!;

describe("Focus target groups load separately (#1106)", () => {
  beforeEach(() => {
    papers.loading = true;
    window.localStorage.clear();
    useShellStore.getState().clearDataSyncErrors();
    useTodayPlanStore.getState().setOwner("user-123");
  });

  it("keeps a ready task selectable while only Papers loads", () => {
    render(<FocusWorkspace userId="user-123" />);
    expect(screen.getByRole("status", { name: "Loading papers" })).toBeInTheDocument();
    expect(screen.queryByRole("status", { name: "Loading notes" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Alpha/ }));
    expect(screen.getByRole("button", { name: "Start focus" })).toBeEnabled();
  });

  it("offers a retry on the failed list alone, without calling it empty", () => {
    papers.loading = false;
    render(<FocusWorkspace userId="user-123" />);
    act(() => useShellStore.getState().setDataSyncError("papers", "Failed to fetch papers"));
    const card = within(group(/^Papers/));
    expect(card.getByRole("alert")).toHaveTextContent("Failed to fetch papers");
    expect(card.queryByText("No papers to read")).toBeNull();
    expect(within(group(/^Notes/)).getByText("No notes yet")).toBeInTheDocument();
    const before = useShellStore.getState().dataSyncRetryCounters;
    fireEvent.click(card.getByRole("button", { name: /retry|try again/i }));
    expect(useShellStore.getState().dataSyncRetryCounters).toEqual({ ...before, papers: before.papers + 1 });
  });
});
