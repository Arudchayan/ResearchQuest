import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { PaperInspector } from "../../components/papers/PaperInspector";
import type { Paper } from "../../types/database";
import { TooltipProvider } from "../../components/ui/tooltip";

// Mock dependencies
vi.mock("../../components/topics/TopicSelector", () => ({
  TopicSelector: () => <div data-testid="topic-selector">Topics</div>,
}));

vi.mock("../../components/ui/ConfirmDialog", () => ({
  ConfirmDialog: () => null,
}));

vi.mock("../../components/papers/CitationDialog", () => ({
  CitationDialog: () => null,
}));

// Mock Store and Hooks
const {
  mockSetSelectedNote,
  mockSetSelectedPaper,
  mockSetCurrentView,
  mockCreateNote,
  mockGetTopicIds,
  mockAttachTopic,
} = vi.hoisted(() => ({
  mockSetSelectedNote: vi.fn(),
  mockSetSelectedPaper: vi.fn(),
  mockSetCurrentView: vi.fn(),
  mockCreateNote: vi.fn(),
  mockGetTopicIds: vi.fn(),
  mockAttachTopic: vi.fn(),
}));

vi.mock("../../store/appStore", () => {
  const state = {
    user: { id: "user1" },
    ideas: [],
    notes: [],
    papers: [],
    setSelectedNote: mockSetSelectedNote,
    setSelectedPaper: mockSetSelectedPaper,
    setCurrentView: mockSetCurrentView,
  };
  const useAppStore = (select: (store: typeof state) => unknown) => select(state);
  return { useAppStore: Object.assign(useAppStore, { getState: () => state }) };
});

vi.mock("../../hooks/useIdeas", () => ({ useIdeas: () => ({}) }));

vi.mock("../../hooks/useNotes", () => ({
  useNotes: () => ({
    createNote: mockCreateNote,
  }),
}));

vi.mock("../../hooks/useTopics", () => ({
  useTopics: () => ({
    getTopicIdsForEntity: mockGetTopicIds,
    attachTopicToEntity: mockAttachTopic,
  }),
}));

describe("PaperInspector Actions", () => {
  const mockPaper: Paper = {
    id: "paper1",
    user_id: "user1",
    title: "Test Paper",
    authors: ["Author A"],
    publication_date: "2023-01-01",
    status: "To Read",
    created_at: "2023-01-01T00:00:00Z",
    updated_at: "2023-01-01T00:00:00Z",
    source_url: "https://example.com",
    doi: "10.1234/5678",
    abstract: "This is a test abstract.",
    topic_ids: [],
  };

  const mockOnUpdate = vi.fn();
  const mockOnDelete = vi.fn();

  beforeEach(() => {
    vi.resetAllMocks();
    window.history.replaceState(null, "", "/papers/paper1");
    mockGetTopicIds.mockResolvedValue(["origin", "other"]);
    mockAttachTopic.mockResolvedValue(true);
  });

  it.each(["clear", "rename"])("sends the intended abstract patch on %s", async (action) => {
    mockOnUpdate.mockResolvedValue(true);
    render(
      <TooltipProvider>
        <PaperInspector paper={mockPaper} onUpdate={mockOnUpdate} onDelete={mockOnDelete} />
      </TooltipProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Edit paper" }));
    const isClear = action === "clear";
    if (isClear) {
      fireEvent.change(screen.getByLabelText("Abstract"), {
        target: { value: "" },
      });
    } else {
      fireEvent.change(screen.getByRole("textbox", { name: "Title" }), {
        target: { value: "Renamed" },
      });
    }
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mockOnUpdate).toHaveBeenCalledTimes(1));
    const [id, patch] = mockOnUpdate.mock.calls[0];
    expect(id).toBe(mockPaper.id);
    expect(Object.hasOwn(patch, "abstract")).toBe(isClear);
    expect(patch.abstract).toBe(isClear ? null : undefined);
    expect(Object.hasOwn(patch, "title")).toBe(!isClear);
    expect(patch.title).toBe(isClear ? undefined : "Renamed");
  });

  it("claims no reading progress until a place is recorded, whatever the status", () => {
    const { rerender } = render(<PaperInspector paper={{ ...mockPaper, status: "Reading" }} onUpdate={mockOnUpdate} onDelete={mockOnDelete} onClose={vi.fn()} />);
    expect(screen.queryByText(/%/)).not.toBeInTheDocument();
    rerender(<PaperInspector paper={{ ...mockPaper, status: "Reading", reading_position: "14 of 32" }} onUpdate={mockOnUpdate} onDelete={mockOnDelete} onClose={vi.fn()} />);
    expect(screen.getByRole("textbox", { name: "Reading position" })).toHaveValue("14 of 32");
    expect(screen.getByText("44%")).toBeInTheDocument();
  });

  it("offers a new note about the paper", () => {
    render(
      <TooltipProvider delayDuration={0}>
        <PaperInspector
          paper={mockPaper}
          onUpdate={mockOnUpdate}
          onDelete={mockOnDelete}
        />
      </TooltipProvider>,
    );

    // Look for the button by aria-label since we replaced title
    const createButton = screen.getByRole("button", {
      name: "New note about this paper",
    });
    expect(createButton).toBeInTheDocument();
  });

  it("should call createNote and navigate when button is clicked", async () => {
    const newNote = { id: "note1", title: "Notes on: Test Paper" };
    mockCreateNote.mockResolvedValue(newNote);

    render(
      <TooltipProvider delayDuration={0}>
        <PaperInspector
          paper={mockPaper}
          onUpdate={mockOnUpdate}
          onDelete={mockOnDelete}
        />
      </TooltipProvider>,
    );

    const createButton = screen.getByRole("button", {
      name: "New note about this paper",
    });
    fireEvent.click(createButton);

    expect(mockCreateNote).toHaveBeenCalledWith({
      title: "Notes on: Test Paper",
      markdown_body: expect.stringContaining("# Test Paper"),
      linked_entity_ids: ["paper1"],
    });

    // Wait for async actions
    await new Promise(process.nextTick);

    expect(mockSetSelectedNote).toHaveBeenCalledWith(newNote);
    expect(mockSetSelectedPaper).toHaveBeenCalledWith(null);
    expect(window.location.pathname).toBe("/notes/note1");
    expect(mockGetTopicIds).not.toHaveBeenCalled();
    expect(mockAttachTopic).not.toHaveBeenCalled();
  });

  it("attaches only the topic the displayed paper was opened from", async () => {
    window.history.replaceState(null, "", "/papers/paper1?fromTopic=origin");
    mockCreateNote.mockResolvedValue({
      id: "note1",
      title: "Notes on: Test Paper",
    });
    render(
      <TooltipProvider delayDuration={0}>
        <PaperInspector paper={mockPaper} onUpdate={mockOnUpdate} />
      </TooltipProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "New note about this paper" }));
    await waitFor(() => expect(window.location.pathname).toBe("/notes/note1"));
    expect(mockGetTopicIds).toHaveBeenCalledWith("paper1", "paper");
    expect(mockAttachTopic).toHaveBeenCalledExactlyOnceWith(
      "origin",
      "note1",
      "note",
    );
  });

  it("does not create a second note while the origin topic lookup is pending", async () => {
    window.history.replaceState(null, "", "/papers/paper1?fromTopic=origin");
    mockCreateNote.mockResolvedValue({ id: "note1" });
    let finishLookup!: (ids: string[]) => void;
    mockGetTopicIds.mockReturnValue(new Promise<string[]>((resolve) => {
      finishLookup = resolve;
    }));
    render(
      <TooltipProvider delayDuration={0}>
        <PaperInspector paper={mockPaper} onUpdate={mockOnUpdate} />
      </TooltipProvider>,
    );

    const createButton = screen.getByRole("button", { name: "New note about this paper" });
    fireEvent.click(createButton);
    await waitFor(() => expect(mockGetTopicIds).toHaveBeenCalledOnce());
    fireEvent.click(createButton);
    expect(mockCreateNote).toHaveBeenCalledOnce();
    expect(createButton).toBeDisabled();

    finishLookup(["origin"]);
    await waitFor(() => expect(window.location.pathname).toBe("/notes/note1"));
    expect(mockAttachTopic).toHaveBeenCalledExactlyOnceWith(
      "origin",
      "note1",
      "note",
    );
  });

  it("allows retry when the note was not created", async () => {
    mockCreateNote.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "note1" });
    render(
      <TooltipProvider delayDuration={0}>
        <PaperInspector paper={mockPaper} onUpdate={mockOnUpdate} />
      </TooltipProvider>,
    );

    const createButton = screen.getByRole("button", { name: "New note about this paper" });
    fireEvent.click(createButton);
    await waitFor(() => expect(createButton).toBeEnabled());
    fireEvent.click(createButton);
    await waitFor(() => expect(window.location.pathname).toBe("/notes/note1"));
    expect(mockCreateNote).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["/papers/paper1?fromTopic=unrelated", true],
    ["/papers/different?fromTopic=origin", false],
  ])(
    "does not inherit unrelated or stale context: %s",
    async (url, checksLink) => {
      window.history.replaceState(null, "", url);
      mockCreateNote.mockResolvedValue({ id: "note1" });
      render(
        <TooltipProvider delayDuration={0}>
          <PaperInspector paper={mockPaper} onUpdate={mockOnUpdate} />
        </TooltipProvider>,
      );

      fireEvent.click(
        screen.getByRole("button", { name: "New note about this paper" }),
      );
      await waitFor(() =>
        expect(window.location.pathname).toBe("/notes/note1"),
      );
      expect(mockGetTopicIds).toHaveBeenCalledTimes(checksLink ? 1 : 0);
      expect(mockAttachTopic).not.toHaveBeenCalled();
    },
  );

  it("still opens the saved note if linking the topic fails", async () => {
    window.history.replaceState(null, "", "/papers/paper1?fromTopic=origin");
    const note = { id: "note1" };
    mockCreateNote.mockResolvedValue(note);
    mockAttachTopic.mockResolvedValue(false);
    render(
      <TooltipProvider delayDuration={0}>
        <PaperInspector paper={mockPaper} onUpdate={mockOnUpdate} />
      </TooltipProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "New note about this paper" }));
    await waitFor(() => expect(window.location.pathname).toBe("/notes/note1"));
    expect(mockSetSelectedNote).toHaveBeenCalledWith(note);
  });
});
