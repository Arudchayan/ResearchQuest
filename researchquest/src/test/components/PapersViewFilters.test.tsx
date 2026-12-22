import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PapersView } from "../../components/papers/PapersView";
import { useTopicsStore } from "../../store/topicsStore";
import type { PaperTopicLinks } from "../../hooks/usePaperTopicLinks";
import type { TopicWithCounts } from "../../types/database";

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

const { mockState, linksRef, download } = vi.hoisted(() => {
  const mk = (id: string, title: string, status: string) => ({
    id,
    title,
    authors: [],
    user_id: "user1",
    created_at: "2023-01-01",
    updated_at: "2023-01-01",
    status,
  });
  return {
    mockState: {
      papers: [
        mk("1", "Graph alpha", "To Read"),
        mk("2", "Graph beta", "Reading"),
        mk("3", "Graph gamma", "Read"),
        mk("4", "Other delta", "Reading"),
      ],
      papersLoading: false,
      selectedPaper: null,
      setSelectedPaper: vi.fn(),
      user: { id: "user1" },
      dataSyncErrors: { notes: null, papers: null, ideas: null },
    },
    linksRef: { current: null as PaperTopicLinks | null },
    download: vi.fn(),
  };
});

vi.mock("../../store/appStore", () => {
  const useAppStore = (selector: any) => (selector ? selector(mockState) : mockState);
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
vi.mock("../../hooks/usePaperTopicLinks", () => ({
  usePaperTopicLinks: () => linksRef.current,
}));
vi.mock("../../components/entities/AddPaperView", () => ({ AddPaperView: () => null }));
vi.mock("../../components/entities/PaperDetailView", () => ({ PaperDetailView: () => null }));
vi.mock("../../components/papers/PaperCard", () => ({
  PaperCard: ({ paper }: any) => <div data-testid="paper-row">{paper.title}</div>,
}));
vi.mock("../../utils/export", async (orig) => ({
  ...(await orig<typeof import("../../utils/export")>()),
  downloadFile: download,
}));

const titles = () => screen.queryAllByTestId("paper-row").map((el) => el.textContent);
const topic = (id: string, name: string) => ({ id, name, paper_count: 0 }) as TopicWithCounts;

describe("PapersView reading-status and topic filters", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useTopicsStore.setState({ topics: [topic("t1", "Topic One"), topic("t2", "Topic Two")] });
    linksRef.current = new Map([
      ["1", new Set(["t1"])],
      ["2", new Set(["t1", "t2"])],
      ["3", new Set(["t2"])],
    ]);
  });

  it("intersects status with the search term, exports that scope, and clears independently", async () => {
    vi.useFakeTimers();
    try {
      render(<PapersView />);
      fireEvent.change(screen.getByLabelText("Search papers"), { target: { value: "graph" } });
      fireEvent.change(screen.getByLabelText("Filter by reading status"), {
        target: { value: "Reading" },
      });
      await act(async () => {
        vi.advanceTimersByTime(200);
      });
      expect(titles()).toEqual(["Graph beta"]);

      fireEvent.change(screen.getByLabelText("Filter by reading status"), {
        target: { value: "all" },
      });
      expect(titles().sort()).toEqual(["Graph alpha", "Graph beta", "Graph gamma"]);
      expect(screen.getByLabelText("Search papers")).toHaveValue("graph");
    } finally {
      vi.useRealTimers();
    }
  });

  it("filters by overlapping topics and Unassigned, combined with status, and clears only the topic", () => {
    render(<PapersView />);
    const select = screen.getByLabelText("Filter by topic");

    fireEvent.change(select, { target: { value: "t1" } });
    expect(titles().sort()).toEqual(["Graph alpha", "Graph beta"]);
    fireEvent.change(select, { target: { value: "t2" } });
    expect(titles().sort()).toEqual(["Graph beta", "Graph gamma"]);
    fireEvent.change(select, { target: { value: "unassigned" } });
    expect(titles()).toEqual(["Other delta"]);

    fireEvent.change(select, { target: { value: "t2" } });
    fireEvent.change(screen.getByLabelText("Filter by reading status"), {
      target: { value: "Reading" },
    });
    expect(titles()).toEqual(["Graph beta"]);

    fireEvent.click(screen.getByRole("button", { name: "Clear topic filter" }));
    expect(titles().sort()).toEqual(["Graph beta", "Other delta"]);
    expect(screen.getByLabelText("Filter by reading status")).toHaveValue("Reading");
  });

  it("updates the active topic filter when membership changes", () => {
    const { rerender } = render(<PapersView />);
    fireEvent.change(screen.getByLabelText("Filter by topic"), { target: { value: "t1" } });
    expect(titles().sort()).toEqual(["Graph alpha", "Graph beta"]);
    linksRef.current = new Map([["3", new Set(["t1"])]]);
    rerender(<PapersView />);
    expect(titles()).toEqual(["Graph gamma"]);
  });
});

describe("PapersView publication-year sorting", () => {
  const original = mockState.papers;
  afterEach(() => {
    mockState.papers = original;
  });

  it("keeps undated papers last under their own heading, with a stable tie order", () => {
    const paper = (id: string, title: string, publication_date?: string) => ({
      ...original[0]!,
      id,
      title,
      publication_date,
    });
    mockState.papers = [
      paper("1", "Undated b"),
      paper("2", "Dated 2019", "2019-04-01"),
      paper("3", "Undated a"),
      paper("4", "Dated 2023", "2023"),
    ];
    const { rerender } = render(<PapersView />);
    const sort = screen.getByLabelText("Sort papers");

    fireEvent.change(sort, { target: { value: "year_desc" } });
    expect(titles()).toEqual(["Dated 2023", "Dated 2019", "Undated a", "Undated b"]);
    expect(screen.getByRole("heading", { name: "Unknown publication year (2)" })).toBeInTheDocument();

    fireEvent.change(sort, { target: { value: "year_asc" } });
    expect(titles()).toEqual(["Dated 2019", "Dated 2023", "Undated a", "Undated b"]);

    mockState.papers = [...mockState.papers].reverse();
    rerender(<PapersView />);
    expect(titles()).toEqual(["Dated 2019", "Dated 2023", "Undated a", "Undated b"]);

    fireEvent.change(sort, { target: { value: "title_asc" } });
    expect(screen.queryByRole("heading", { name: /Unknown publication year/ })).not.toBeInTheDocument();
  });
});

describe("PapersView export preview", () => {
  const original = mockState.papers;
  afterEach(() => {
    mockState.papers = original;
  });

  it("previews each scope's count and exports exactly that many papers", async () => {
    mockState.papers = Array.from({ length: 100 }, (_, i) => ({
      ...original[0]!,
      id: `p${i}`,
      title: i < 7 ? `Match ${i}` : `Filler ${i}`,
      status: i < 7 ? "Read" : "To Read",
    }));
    const user = userEvent.setup();
    render(<PapersView />);
    fireEvent.change(screen.getByLabelText("Filter by reading status"), {
      target: { value: "Read" },
    });
    const exportJson = async (scopeLabel?: string) => {
      await user.click(screen.getByRole("button", { name: "Export" }));
      expect(screen.getByText("Filtered by status Read")).toBeInTheDocument();
      if (scopeLabel) {
        await user.click(screen.getByRole("menuitemradio", { name: scopeLabel }));
      }
      await user.click(screen.getByRole("menuitem", { name: /^JSON/ }));
      return JSON.parse(download.mock.calls.at(-1)![0] as string) as unknown[];
    };

    expect(await exportJson()).toHaveLength(7);
    expect(await exportJson("Full library: 100 papers")).toHaveLength(100);
    // Reopening starts from the current results again.
    await user.click(screen.getByRole("button", { name: "Export" }));
    expect(screen.getByRole("menuitemradio", { name: "Current results: 7 papers" })).toBeChecked();
  });
});
