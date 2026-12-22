import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FocusWorkspace } from "../../components/focus/FocusWorkspace";
import { useTodayPlanStore } from "../../store/todayPlanStore";

vi.mock("../../lib/supabase", () => ({ supabase: {} }));
vi.mock("../../hooks/useNotes", () => ({ useNotes: () => ({ notes: [], loading: false }) }));
vi.mock("../../hooks/usePapers", () => ({ usePapers: () => ({ papers: [], loading: false }) }));
vi.mock("../../hooks/useTasks", () => ({
  useTasks: () => ({
    tasks: ["Alpha", "Bravo", "Charlie", "Delta", "Echo"].map((title) => ({
      id: title,
      title,
      completed: false,
      due_date: null,
    })),
    loading: false,
  }),
}));

describe("Focus task suggestions", () => {
  beforeEach(() => {
    window.localStorage.clear();
    useTodayPlanStore.getState().setOwner("user-123");
    useTodayPlanStore.getState().pin("Bravo");
    useTodayPlanStore.getState().pin("Delta");
  });

  it("separates the Today plan from other open tasks, with no task in both", () => {
    render(<FocusWorkspace userId="user-123" />);
    const titles = (name: string) =>
      within(screen.getByRole("list", { name }))
        .getAllByRole("button")
        .map((button) => button.title.replace("Focus on ", ""));

    expect(titles("Today")).toEqual(["Bravo", "Delta"]);
    expect(titles("Other open tasks")).toEqual(["Alpha", "Charlie", "Echo"]);
    expect(screen.getByText("2 planned · 3 more")).toBeInTheDocument();
  });
});
