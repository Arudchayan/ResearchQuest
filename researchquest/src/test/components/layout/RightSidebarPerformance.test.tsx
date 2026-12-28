import { act, render, screen } from "@testing-library/react";
import { RightSidebar } from "../../../components/layout/RightSidebar";
import { useAppStore } from "../../../store/appStore";
import { TooltipProvider } from "../../../components/ui/tooltip";
import { mockSupabaseClient } from "../../mocks/supabase";
import { vi, describe, it, expect, beforeEach } from "vitest";
import type { AppView } from "../../../lib/router";

const { mockUseBacklinks, mockUseRelatedItems } = vi.hoisted(() => ({
  mockUseBacklinks: vi.fn(() => ({ backlinks: [], loading: false })),
  mockUseRelatedItems: vi.fn(() => ({
    relatedItems: [],
    loading: false,
    error: false,
    unavailableTypes: [],
    refresh: vi.fn(),
  })),
}));

// Mock hooks
vi.mock("../../../hooks/useBacklinks", () => ({
  useBacklinks: mockUseBacklinks,
}));
vi.mock("../../../hooks/useRelatedItems", () => ({
  useRelatedItems: mockUseRelatedItems,
}));

describe("RightSidebar Performance", () => {
  beforeEach(() => {
    useAppStore.setState({
      user: { id: "user-1" } as any,
      isRightSidebarOpen: false,
      selectedNote: null,
      selectedPaper: null,
      selectedIdea: null,
    });
    vi.clearAllMocks();
  });

  it("does not fetch data when sidebar is closed", () => {
    useAppStore.setState({ isRightSidebarOpen: false });
    render(<TooltipProvider><RightSidebar /></TooltipProvider>);

    expect(mockUseBacklinks).toHaveBeenCalledWith(
      null,
      null,
      "user-1",
      { enabled: false },
    );
    expect(mockUseRelatedItems).toHaveBeenCalledWith(
      null,
      null,
      "user-1",
      { enabled: false },
    );
  });

  it.each<AppView>(["dashboard", "tasks", "topics", "feeds", "focus", "insights"])(
    "drops record context on %s without clearing the retained selection",
    (currentView) => {
      const selectedNote = { id: "note-1", title: "Retained note" } as never;
      const selectedPaper = { id: "paper-1", title: "Retained paper" } as never;
      const selectedIdea = { id: "idea-1", title: "Retained idea" } as never;
      useAppStore.setState({
        currentView: "notes", isRightSidebarOpen: true, selectedNote, selectedPaper, selectedIdea,
      });
      render(<TooltipProvider><RightSidebar /></TooltipProvider>);
      expect(screen.getByRole("heading", { name: "Backlinks" })).toBeInTheDocument();
      expect(mockUseRelatedItems).toHaveBeenLastCalledWith("note-1", "note", "user-1", { enabled: true });

      act(() => useAppStore.setState({ currentView }));
      expect(screen.queryByRole("heading", { name: "Backlinks" })).not.toBeInTheDocument();
      expect(screen.getByText("Open a note, paper or idea to see what links to it.")).toBeInTheDocument();
      expect(mockUseBacklinks).toHaveBeenLastCalledWith(null, null, "user-1", { enabled: true });
      expect(mockUseRelatedItems).toHaveBeenLastCalledWith(null, null, "user-1", { enabled: true });
      expect(useAppStore.getState()).toMatchObject({ selectedNote, selectedPaper, selectedIdea, isRightSidebarOpen: true });

      act(() => useAppStore.setState({ currentView: "notes" }));
      expect(screen.getByRole("heading", { name: "Backlinks" })).toBeInTheDocument();
      expect(mockUseRelatedItems).toHaveBeenLastCalledWith("note-1", "note", "user-1", { enabled: true });
    },
  );

  it("enables related-data fetches when the sidebar is open", () => {
    useAppStore.setState({ isRightSidebarOpen: true });
    render(<TooltipProvider><RightSidebar /></TooltipProvider>);

    expect(mockUseBacklinks).toHaveBeenCalledWith(
      null,
      null,
      "user-1",
      { enabled: true },
    );
    expect(mockUseRelatedItems).toHaveBeenCalledWith(
      null,
      null,
      "user-1",
      { enabled: true },
    );
    expect(mockSupabaseClient.from).not.toHaveBeenCalled();
    expect(mockSupabaseClient.channel).not.toHaveBeenCalled();
  });
});
