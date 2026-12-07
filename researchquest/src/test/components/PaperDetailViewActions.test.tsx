import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { PaperDetailView } from "../../components/entities/PaperDetailView";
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

vi.mock("../../store/appStore", () => ({
  useAppStore: {
    getState: () => ({
      user: { id: "user1" },
      setSelectedNote: mockSetSelectedNote,
      setSelectedPaper: mockSetSelectedPaper,
      setCurrentView: mockSetCurrentView,
    }),
  },
}));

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

describe("PaperDetailView Actions", () => {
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
        <PaperDetailView paper={mockPaper} onUpdate={mockOnUpdate} onDelete={mockOnDelete} />
      </TooltipProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Edit paper" }));
    const isClear = action === "clear";
    if (isClear) {
      fireEvent.change(screen.getByPlaceholderText("Enter or paste the paper's abstract..."), {
        target: { value: "" },
      });
    } else {
      fireEvent.change(screen.getByRole("textbox", { name: "Paper title" }), {
        target: { value: "Renamed" },
      });
    }
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mockOnUpdate).toHaveBeenCalledTimes(1));
    const [id, patch] = mockOnUpdate.mock.calls[0];
    expect(id).toBe(mockPaper.id);
    expect(Object.hasOwn(patch, "abstract")).toBe(isClear);
    expect(patch.abstract).toBe(isClear ? null : undefined);
    expect(patch).toEqual(isClear ? { abstract: null } : { title: "Renamed" });
  });


  it("preserves an unsaved abstract over a realtime status update and saves only the abstract", async () => {
    mockOnUpdate.mockResolvedValue(true);
    const tree = (paper: Paper) => (
      <TooltipProvider><PaperDetailView paper={paper} onUpdate={mockOnUpdate} /></TooltipProvider>
    );
    const view = render(tree(mockPaper));
    fireEvent.click(screen.getByRole("button", { name: "Edit paper" }));
    fireEvent.change(screen.getByPlaceholderText("Enter or paste the paper's abstract..."), {
      target: { value: "My draft" },
    });
    view.rerender(tree({ ...mockPaper, authors: [...mockPaper.authors], status: "Reading" }));
    expect(screen.getByPlaceholderText("Enter or paste the paper's abstract...")).toHaveValue("My draft");
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mockOnUpdate).toHaveBeenCalledExactlyOnceWith(mockPaper.id, { abstract: "My draft" }));
  });

  it("requires explicit consent to replace a newer same-field value and keeps a failed draft", async () => {
    mockOnUpdate.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const tree = (paper: Paper) => (
      <TooltipProvider><PaperDetailView paper={paper} onUpdate={mockOnUpdate} /></TooltipProvider>
    );
    const view = render(tree(mockPaper));
    fireEvent.click(screen.getByRole("button", { name: "Edit paper" }));
    const input = screen.getByRole("textbox", { name: "Paper title" });
    fireEvent.change(input, { target: { value: "My title" } });
    view.rerender(tree({ ...mockPaper, title: "Newer title" }));
    expect(input).toHaveValue("My title");
    const save = screen.getByRole("button", { name: "Save changes" });
    expect(save).toBeDisabled();
    expect(mockOnUpdate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Keep my edits" }));
    expect(save).toBeEnabled();
    fireEvent.click(save);
    expect(await screen.findByRole("alert")).toHaveTextContent("Your edits are still here.");
    expect(input).toHaveValue("My title");
    fireEvent.click(save);
    await waitFor(() => expect(mockOnUpdate).toHaveBeenCalledTimes(2));
    expect(mockOnUpdate).toHaveBeenLastCalledWith(mockPaper.id, { title: "My title" });
  });

  it("should render the Create Linked Note button", () => {
    render(
      <TooltipProvider delayDuration={0}>
        <PaperDetailView
          paper={mockPaper}
          onUpdate={mockOnUpdate}
          onDelete={mockOnDelete}
        />
      </TooltipProvider>,
    );

    // Look for the button by aria-label since we replaced title
    const createButton = screen.getByRole("button", {
      name: "Create linked note",
    });
    expect(createButton).toBeInTheDocument();
  });

  it("should call createNote and navigate when button is clicked", async () => {
    const newNote = { id: "note1", title: "Notes on: Test Paper" };
    mockCreateNote.mockResolvedValue(newNote);

    render(
      <TooltipProvider delayDuration={0}>
        <PaperDetailView
          paper={mockPaper}
          onUpdate={mockOnUpdate}
          onDelete={mockOnDelete}
        />
      </TooltipProvider>,
    );

    const createButton = screen.getByRole("button", {
      name: "Create linked note",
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
        <PaperDetailView paper={mockPaper} onUpdate={mockOnUpdate} />
      </TooltipProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Create linked note" }));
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
        <PaperDetailView paper={mockPaper} onUpdate={mockOnUpdate} />
      </TooltipProvider>,
    );

    const createButton = screen.getByRole("button", { name: "Create linked note" });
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
        <PaperDetailView paper={mockPaper} onUpdate={mockOnUpdate} />
      </TooltipProvider>,
    );

    const createButton = screen.getByRole("button", { name: "Create linked note" });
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
          <PaperDetailView paper={mockPaper} onUpdate={mockOnUpdate} />
        </TooltipProvider>,
      );

      fireEvent.click(
        screen.getByRole("button", { name: "Create linked note" }),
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
        <PaperDetailView paper={mockPaper} onUpdate={mockOnUpdate} />
      </TooltipProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Create linked note" }));
    await waitFor(() => expect(window.location.pathname).toBe("/notes/note1"));
    expect(mockSetSelectedNote).toHaveBeenCalledWith(note);
  });
});
