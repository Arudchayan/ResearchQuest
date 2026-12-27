import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RightSidebar } from "../../../components/layout/RightSidebar";
import { TooltipProvider } from "../../../components/ui/tooltip";
import { useAppStore } from "../../../store/appStore";

vi.mock("../../../hooks/useBacklinks", () => ({
  useBacklinks: () => ({ backlinks: [], loading: false }),
}));
vi.mock("../../../hooks/useRelatedItems", () => ({
  useRelatedItems: () => ({ relatedItems: [], loading: false }),
}));

const task = {
  id: "task-due",
  title: "Draft methods section",
  due_date: "2026-03-12",
  completed: false,
};

describe("RightSidebar Upcoming focus", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-03-10T09:00:00"));
    window.history.replaceState(null, "", "/");
    useAppStore.setState({
      user: { id: "user-1" } as never,
      isRightSidebarOpen: true,
      currentView: "dashboard",
      tasks: [task] as never,
      selectedNote: null,
      selectedPaper: null,
      selectedIdea: null,
    });
  });

  afterEach(() => vi.useRealTimers());

  it("opens the listed task through its deep link and moves focus to the main region", async () => {
    const main = document.createElement("main");
    main.id = "main-content";
    main.tabIndex = -1;
    document.body.appendChild(main);
    render(<TooltipProvider><RightSidebar /></TooltipProvider>);

    fireEvent.click(screen.getByRole("button", { name: /Open task: Draft methods section/ }));

    expect(window.location.pathname).toBe("/tasks/task-due");
    expect(useAppStore.getState().currentView).toBe("tasks");
    expect(useAppStore.getState().selectedTask).toEqual(expect.objectContaining({ id: "task-due" }));
    await vi.waitFor(() => expect(main).toHaveFocus());
    main.remove();
  });

  it("keeps the empty guidance when nothing is due", () => {
    useAppStore.setState({ tasks: [] as never });
    render(<TooltipProvider><RightSidebar /></TooltipProvider>);
    expect(screen.getByText(/Nothing due in the next seven days/)).toBeInTheDocument();
  });
});
