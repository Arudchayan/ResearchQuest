import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { IdeasBoard } from "../../components/ideas/IdeasBoard";

// Define mock state with loading true
const { mockState } = vi.hoisted(() => {
  return {
    mockState: {
      ideas: [],
      selectedIdea: null,
      setSelectedIdea: vi.fn(),
      user: { id: "user1" },
      ideasLoading: true, // Simulate loading state
    },
  };
});

vi.mock("../../store/appStore", () => {
  const useAppStore = (selector: any) =>
    selector ? selector(mockState) : mockState;
  useAppStore.getState = () => mockState;
  return { useAppStore };
});

vi.mock("../../hooks/useIdeas", () => ({
  useIdeas: () => ({
    createIdea: vi.fn(),
    updateIdea: vi.fn(),
    deleteIdea: vi.fn(),
    restoreIdea: vi.fn(),
  }),
}));

describe("IdeasBoard Loading State", () => {
  it("renders loading skeletons when ideasLoading is true", () => {
    render(<IdeasBoard />);
    // Expect to find elements with role="status" (from Skeleton component)
    const skeletons = screen.getAllByRole("status");
    expect(skeletons.length).toBeGreaterThan(0);
  });
});
