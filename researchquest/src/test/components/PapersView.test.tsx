import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { readingQueueKey } from "../../lib/readingQueue";
import { PapersView } from "../../components/papers/PapersView";
import { useShellStore } from "../../store/shellStore";
import type { Paper } from "../../types/database";

vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count, estimateSize }: { count: number; estimateSize: () => number }) => ({
    getVirtualItems: () =>
      Array.from({ length: count }, (_, i) => ({
        index: i,
        key: i,
        size: estimateSize(),
        start: i * estimateSize(),
        lane: 0,
      })),
    getTotalSize: () => count * estimateSize(),
    measure: () => {},
  }),
}));

const { mockState } = vi.hoisted(() => {
  const papers: any[] = [
    {
      id: "1",
      title: "Optimized React",
      authors: ["Bolt"],
      publication_date: "2023-01-01",
      user_id: "user1",
      created_at: "2023-01-01",
      updated_at: "2023-01-01",
      doi: "10.1000/1",
      abstract: "Speed",
      status: "read",
      citation_count: 0,
    },
    {
      id: "2",
      title: "Slow React",
      authors: ["Snail"],
      publication_date: "2023-01-01",
      user_id: "user1",
      created_at: "2023-01-01",
      updated_at: "2023-01-01",
      doi: "10.1000/2",
      abstract: "Slow",
      status: "read",
      citation_count: 0,
    },
  ];
  return {
    mockState: {
      papers,
      papersLoading: false,
      selectedPaper: null,
      setSelectedPaper: vi.fn(),
      user: { id: "user1" },
      dataSyncErrors: {
        notes: null,
        papers: null,
        ideas: null,
      },
    },
  };
});

vi.mock("../../store/appStore", () => {
  const useAppStore = (selector: any) =>
    selector ? selector(mockState) : mockState;
  useAppStore.getState = () => mockState;
  return { useAppStore };
});

vi.mock("../../hooks/usePapers", () => ({
  usePapers: () => ({
    createPaper: vi.fn(),
    updatePaper: vi.fn(),
    searchPaperByDOI: vi.fn(),
    searchPapersByQuery: vi.fn(),
  }),
}));

// Mock other components used in PapersView to avoid rendering them fully
vi.mock("../../components/entities/AddPaperView", () => ({
  AddPaperView: () => <div>AddPaperView</div>,
}));
vi.mock("../../components/entities/PaperDetailView", () => ({
  PaperDetailView: () => <div>PaperDetailView</div>,
}));
vi.mock("../../components/layout/OnboardingGuide", () => ({
  OnboardingGuide: () => <div>OnboardingGuide</div>,
}));
// Mock dialog (forwards className; Title renders a heading so the drawer
// DOM depth matches the real Radix primitives)
vi.mock("@radix-ui/react-dialog", () => ({
  Root: ({ children }: any) => <div>{children}</div>,
  Portal: ({ children }: any) => <div>{children}</div>,
  Overlay: ({ children }: any) => <div>{children}</div>,
  Content: ({ children, className }: any) => (
    <div role="dialog" aria-modal="true" className={className}>
      {children}
    </div>
  ),
  Close: ({ children }: any) => <div>{children}</div>,
  Title: ({ children, className }: any) => (
    <h2 className={className}>{children}</h2>
  ),
}));

describe("PapersView", () => {
  it("renders papers list", () => {
    render(<PapersView />);
    expect(screen.getByText("Optimized React")).toBeInTheDocument();
    expect(screen.getByText("Slow React")).toBeInTheDocument();
  });

  it("keeps a manually reordered queue when the main library sort changes and after remount", () => {
    const key = readingQueueKey("user1");
    localStorage.removeItem(key);
    mockState.papers.push({ ...mockState.papers[0], id: "3", title: "Alpha Paper", doi: "10.1000/3" });
    const queueOrder = () => within(screen.getByRole("list", { name: "Reading queue order" }))
      .getAllByRole("listitem").map(row => row.querySelector("span")?.textContent);
    try {
      const view = render(<PapersView />);
      fireEvent.click(screen.getByRole("button", { name: "Reading queue (0)" }));
      for (const id of ["1", "2", "3"]) {
        fireEvent.change(screen.getByLabelText("Add a loaded paper"), { target: { value: id } });
        fireEvent.click(screen.getByRole("button", { name: "Add to queue" }));
      }
      expect(queueOrder()).toEqual(["Optimized React", "Slow React", "Alpha Paper"]);
      fireEvent.click(screen.getByRole("button", { name: "Move Alpha Paper, position 3, up" }));
      fireEvent.click(screen.getByRole("button", { name: "Move Alpha Paper, position 2, up" }));
      expect(queueOrder()).toEqual(["Alpha Paper", "Optimized React", "Slow React"]);
      fireEvent.change(screen.getByRole("combobox", { name: "Sort papers" }), { target: { value: "title_desc" } });
      expect(screen.getAllByRole("button", { name: /^Open paper:/ }).map(button => button.dataset.paperId)).toEqual(["2", "1", "3"]);
      expect(queueOrder()).toEqual(["Alpha Paper", "Optimized React", "Slow React"]);
      view.unmount();
      render(<PapersView />);
      fireEvent.click(screen.getByRole("button", { name: "Reading queue (3)" }));
      expect(queueOrder()).toEqual(["Alpha Paper", "Optimized React", "Slow React"]);
    } finally {
      mockState.papers.pop();
      localStorage.removeItem(key);
    }
  });

  it("uses a full-width mobile detail panel when a paper is selected", () => {
    mockState.selectedPaper = mockState.papers[0] as Paper;

    render(<PapersView />);

    const detailPanel = screen.getByText("Paper Details").closest("div")?.parentElement?.parentElement;

    expect(detailPanel).toHaveClass("w-full");
    expect(detailPanel).toHaveClass("lg:w-[500px]");
    expect(detailPanel).toHaveClass("absolute");
    expect(detailPanel).toHaveClass("lg:relative");

    mockState.selectedPaper = null;
  });

  it("keeps cached papers available and lets users retry on the same screen", () => {
    mockState.dataSyncErrors.papers = {
      resource: "papers",
      message: "Papers unavailable",
    };

    render(<PapersView />);

    expect(screen.getByRole("alert")).toHaveTextContent("Papers unavailable");
    expect(screen.getByText("Optimized React")).toBeInTheDocument();
    const before = useShellStore.getState().dataSyncRetryCounters;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(useShellStore.getState().dataSyncRetryCounters).toEqual({
      ...before,
      papers: before.papers + 1,
    });

    mockState.dataSyncErrors.papers = null;
  });
});
