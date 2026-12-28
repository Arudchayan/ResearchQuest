import { act, render, screen, fireEvent, waitFor } from "@testing-library/react";
import {
  vi,
  describe,
  it,
  expect,
  beforeEach,
  beforeAll,
  afterAll,
} from "vitest";
import { fullText } from "./fullText";
import { CommandPalette } from "../../components/layout/CommandPalette";
import { useAppStore } from "../../store/appStore";

// Server search-parity coverage: global_search now returns task/topic rows,
// and the client union fallback for tasks/topics stays intact.
let mockNotes = [{ id: "1", title: "Test Note", markdown_body: "" }];
let mockPapers: { id: string; title: string; doi?: string }[] = [{ id: "1", title: "Test Paper" }];
let mockIdeas = [{ id: "1", title: "Test Idea" }];
let mockTasks = [{ id: "task-1", title: "Test Task" }];

const mocks = vi.hoisted(() => ({
  createNote: vi.fn(),
  createIdea: vi.fn(),
  createTask: vi.fn(),
  rpc: vi.fn(),
  from: vi.fn(),
  eq: vi.fn(),
  regexIMatch: vi.fn(),
  maybeSingle: vi.fn(),
  exportData: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("../../hooks/useNotes", () => ({
  useNotes: () => ({
    notes: mockNotes,
    createNote: mocks.createNote,
  }),
}));

vi.mock("../../hooks/usePapers", () => ({
  usePapers: () => ({
    papers: mockPapers,
  }),
}));

vi.mock("../../hooks/useIdeas", () => ({
  useIdeas: () => ({ ideas: mockIdeas, createIdea: mocks.createIdea }),
}));

vi.mock("../../hooks/useTasks", () => ({
  useTasks: () => ({ tasks: mockTasks, createTask: mocks.createTask }),
}));

vi.mock("../../lib/supabase", () => ({
  supabase: { rpc: mocks.rpc, from: mocks.from },
  isDemoMode: true,
}));

vi.mock("../../utils/export", () => ({
  exportData: mocks.exportData,
}));

vi.mock("sonner", () => ({
  toast: { success: mocks.toastSuccess, error: mocks.toastError },
}));

async function openPalette() {
  fireEvent.keyDown(document, { key: "k", metaKey: true });
  await waitFor(() => {
    expect(
      screen.getByPlaceholderText("Type a command or search..."),
    ).toBeInTheDocument();
  });
}

function searchFor(value: string) {
  fireEvent.change(
    screen.getByPlaceholderText("Type a command or search..."),
    { target: { value } },
  );
}

describe("CommandPalette server search parity (tasks/topics)", () => {
  const originalScrollIntoView = window.HTMLElement.prototype.scrollIntoView;

  beforeAll(async () => {
    await import("../../components/layout/CommandPaletteIndex");
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
  });

  afterAll(() => {
    window.HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockNotes = [{ id: "1", title: "Test Note", markdown_body: "" }];
    mockPapers = [{ id: "1", title: "Test Paper" }];
    mockIdeas = [{ id: "1", title: "Test Idea" }];
    mockTasks = [{ id: "task-1", title: "Test Task" }];
    const paperQuery = {
      select: vi.fn().mockReturnThis(),
      eq: mocks.eq.mockReturnThis(),
      regexIMatch: mocks.regexIMatch.mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      maybeSingle: mocks.maybeSingle,
    };
    mocks.from.mockReturnValue(paperQuery);
    mocks.maybeSingle.mockResolvedValue({ data: null, error: null });
    mocks.exportData.mockResolvedValue(undefined);
    mocks.createNote.mockResolvedValue({ id: "note-new", title: "Untitled Note" });
    mocks.createIdea.mockResolvedValue({ id: "idea-new", title: "Untitled Idea" });
    mocks.createTask.mockResolvedValue({ id: "task-new", title: "Untitled Task" });
    useAppStore.setState({
      effectiveTheme: "light",
      setTheme: vi.fn(),
      setCurrentView: vi.fn(),
      setSelectedNote: vi.fn(),
      setSelectedPaper: vi.fn(),
      setSelectedIdea: vi.fn(),
      user: { id: "test-user" } as any,
      tasks: [{ id: "task-1", title: "Test Task" } as any],
      topics: {},
    });
  });

  it("cancels a pending search and waits for the closing quote before searching", async () => {
    mocks.rpc.mockResolvedValue({ data: [], error: null });
    render(<CommandPalette />);
    await openPalette();
    vi.useFakeTimers();
    try {
      searchFor("field");
      searchFor('"field note');
      expect(screen.getByRole("combobox", { name: "Command Menu" })).toHaveAttribute("aria-invalid", "true");
      expect(screen.getByText("Close the quotation mark to search for an exact phrase.")).toBeVisible();
      expect(screen.queryByText("Searching your workspace…")).not.toBeInTheDocument();
      await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
      expect(mocks.rpc).not.toHaveBeenCalled();
      expect(mocks.from).not.toHaveBeenCalled();

      searchFor('"field note"');
      expect(screen.queryByText("Close the quotation mark to search for an exact phrase.")).not.toBeInTheDocument();
      await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
      expect(mocks.rpc).toHaveBeenCalledTimes(1);
      expect(mocks.rpc).toHaveBeenCalledWith("global_search", expect.objectContaining({
        search_query: '"field note"',
      }));
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps an exact DOI match ahead of other server hits without retaining title-only paper hits", async () => {
    mockPapers = [
      { id: "doi-paper", title: "DOI paper", doi: "10.1087/20150211" },
      { id: "title-paper", title: "Title only 10.1087/20150211" },
      { id: "similar-doi", title: "Similar DOI", doi: "10.1087/201502110" },
    ];
    mocks.rpc.mockResolvedValue({
      data: [{
        entity_type: "note",
        entity_id: "1",
        title: "Test Note",
        snippet: "remote DOI search response",
        rank: 1,
        updated_at: new Date().toISOString(),
      }],
      error: null,
    });
    render(<CommandPalette />);
    await openPalette();
    searchFor("10.1087/20150211");

    expect(await screen.findByText("remote DOI search response")).toBeVisible();
    const paper = screen.getByRole("option", { name: /^DOI paper\s*Paper$/i });
    const note = screen.getByRole("option", { name: /Test Note.*remote DOI search response/i });
    expect(paper).toBeVisible();
    expect(paper.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText("Title only 10.1087/20150211")).not.toBeInTheDocument();
    expect(screen.queryByText("Similar DOI")).not.toBeInTheDocument();

    searchFor("https://doi.org/10.1087/99999999");
    expect(screen.queryByText("DOI paper")).not.toBeInTheDocument();
    expect(screen.getByRole("option", { name: /Create note/ })).toBeVisible();
  });

  it("opens a saved DOI hit outside the loaded library window", async () => {
    const paper = { id: "external-window", title: "Older saved paper", doi: "10.48550/arXiv.1706.03762" };
    mocks.rpc.mockResolvedValue({ data: [], error: null });
    mocks.maybeSingle.mockResolvedValue({ data: paper, error: null });
    render(<CommandPalette />);
    await openPalette();
    searchFor("HTTPS://DOI.ORG/10.48550/arXiv.1706.03762");

    const hit = await screen.findByRole("option", { name: /Older saved paper\s*Paper/i });
    expect(mocks.from).toHaveBeenCalledWith("papers");
    expect(mocks.eq.mock.calls).toEqual([["user_id", "test-user"]]);
    expect(mocks.regexIMatch.mock.calls).toEqual([
      ["doi", String.raw`^10\.48550/arxiv\.1706\.03762$`],
    ]);
    fireEvent.click(hit);
    expect(useAppStore.getState().setSelectedPaper).toHaveBeenCalledWith(paper);
  });

  it("renders server task and topic rows with snippets (no longer dropped)", async () => {
    mocks.rpc.mockResolvedValue({
      data: [
        {
          entity_type: "task",
          entity_id: "task-1",
          title: "Test Task",
          snippet: "task excerpt",
          rank: 0.8,
          updated_at: new Date().toISOString(),
        },
        {
          entity_type: "topic",
          entity_id: "topic-9",
          title: "Test Topic",
          snippet: "topic excerpt",
          rank: 0.7,
          updated_at: new Date().toISOString(),
        },
      ],
      error: null,
    });
    render(<CommandPalette />);
    await openPalette();
    searchFor("Test");

    await waitFor(() => {
      expect(mocks.rpc).toHaveBeenCalledWith(
        "global_search",
        expect.objectContaining({ search_query: "Test" }),
      );
    });
    await waitFor(() => {
      expect(screen.getByText(fullText("Test Task"))).toBeInTheDocument();
      expect(screen.getByText(fullText("task excerpt"))).toBeInTheDocument();
      expect(screen.getByText(fullText("Test Topic"))).toBeInTheDocument();
      expect(screen.getByText(fullText("topic excerpt"))).toBeInTheDocument();
      // Locally cached matches the response lacks stay searchable, once each.
      expect(screen.getAllByText(fullText("Test Paper"))).toHaveLength(1);
      expect(screen.getAllByText(fullText("Test Note"))).toHaveLength(1);
    });
    // task-1 exists in both server rows and the client index: deduped to one.
    expect(screen.getAllByText(fullText("Test Task"))).toHaveLength(1);
  });

  it("unions client task/topic extras when the server returns other types", async () => {
    useAppStore.setState({
      topics: {
        "topic-9": {
          id: "topic-9",
          name: "Test Topic",
          description: "client-side topic",
        } as any,
      },
    });
    mocks.rpc.mockResolvedValue({
      data: [
        {
          entity_type: "note",
          entity_id: "1",
          title: "Test Note",
          snippet: "server note excerpt",
          rank: 0.9,
          updated_at: new Date().toISOString(),
        },
      ],
      error: null,
    });
    render(<CommandPalette />);
    await openPalette();
    searchFor("Test");

    await waitFor(() => {
      expect(screen.getByText(fullText("server note excerpt"))).toBeInTheDocument();
    });
    // Union fallback intact: client task/topic matches join server rows.
    await waitFor(() => {
      expect(screen.getByText(fullText("Test Task"))).toBeInTheDocument();
      expect(screen.getByText(fullText("Test Topic"))).toBeInTheDocument();
    });
  });

  it("shows matches from a note body and clears those hits when the query changes", async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: [
        {
          entity_type: "note",
          entity_id: "1",
          title: "Test Note",
          snippet: "An experiment on longitudinal neuroplasticity",
          rank: 0.9,
          updated_at: new Date().toISOString(),
        },
      ],
      error: null,
    }).mockResolvedValue({ data: null, error: null });
    render(<CommandPalette />);
    await openPalette();
    searchFor("neuroplasticity");

    expect(await screen.findByText(fullText("An experiment on longitudinal neuroplasticity"))).toBeVisible();
    expect(screen.getByRole("option", { name: /Test Note/ })).toBeVisible();
    expect(screen.queryByText("No results found.")).not.toBeInTheDocument();

    searchFor("Test Task");
    expect(screen.queryByText("An experiment on longitudinal neuroplasticity")).not.toBeInTheDocument();
    expect(screen.getByText("Test Task")).toBeVisible();
  });

  function deferNoteBodyMatch() {
    let resolve!: (result: unknown) => void;
    mocks.rpc.mockImplementationOnce(() => new Promise((done) => {
      resolve = done;
    }));
    return async () => {
      await waitFor(() => expect(mocks.rpc).toHaveBeenCalled());
      resolve({
        data: [{
          entity_type: "note",
          entity_id: "1",
          title: "Test Note",
          snippet: "Delayed neuroplasticity match",
          rank: 0.9,
          updated_at: "2026-11-30T00:00:00Z",
        }],
        error: null,
      });
      return screen.findByRole("option", { name: /Test Note/ });
    };
  }

  it("opens a late-arriving existing result by default instead of creating a note", async () => {
    const arrive = deferNoteBodyMatch();
    render(<CommandPalette />);
    await openPalette();
    searchFor("neuroplasticity");
    const input = screen.getByRole("combobox", { name: "Command Menu" });
    const create = screen.getByRole("option", { name: /Create note/ });
    await waitFor(() => expect(create).toHaveAttribute("aria-selected", "true"));

    const match = await arrive();
    await waitFor(() => expect(match).toHaveAttribute("aria-selected", "true"));
    expect(create).toHaveAttribute("aria-selected", "false");
    fireEvent.keyDown(input, { key: "Enter" });

    expect(useAppStore.getState().setSelectedNote).toHaveBeenCalledWith(
      expect.objectContaining({ id: "1" }),
    );
    expect(mocks.createNote).not.toHaveBeenCalled();
  });

  it("keeps the command being typed when results arrive late, so Enter runs it", async () => {
    mocks.rpc.mockResolvedValue({
      data: [{ entity_type: "note", entity_id: "note-9", title: "Keyboard shortcuts for reading", rank: 1, snippet: null }],
      error: null,
    });
    render(<CommandPalette />);
    await openPalette();
    searchFor("keyboard short");
    const command = screen.getByRole("option", { name: "Keyboard shortcuts" });
    await waitFor(() => expect(command).toHaveAttribute("aria-selected", "true"));
    await screen.findByRole("option", { name: /shortcuts for reading/ });
    expect(screen.getByRole("option", { name: "Keyboard shortcuts" })).toHaveAttribute("aria-selected", "true");
  });

  it("preserves a deliberate keyboard choice when a server match arrives", async () => {
    const arrive = deferNoteBodyMatch();
    mockTasks = [{ id: "task-1", title: "neuroplasticity task" }];
    render(<CommandPalette />);
    await openPalette();
    searchFor("neuroplasticity");
    const input = screen.getByRole("combobox", { name: "Command Menu" });
    const task = screen.getByRole("option", { name: /neuroplasticity task/ });
    const create = screen.getByRole("option", { name: /Create note/ });
    await waitFor(() => expect(task).toHaveAttribute("aria-selected", "true"));

    fireEvent.keyDown(input, { key: "End" });
    await waitFor(() => expect(create).toHaveAttribute("aria-selected", "true"));
    const match = await arrive();
    expect(match).toHaveAttribute("aria-selected", "false");
    expect(create).toHaveAttribute("aria-selected", "true");

    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(mocks.createNote).toHaveBeenCalledExactlyOnceWith({
      title: "neuroplasticity",
      markdown_body: "neuroplasticity",
    }));
  });


  it("does not create a note when the highlighted result disappears", async () => {
    const row = (id: string, title: string) => ({
      entity_type: "note",
      entity_id: id,
      title,
      snippet: "",
      rank: 1,
      updated_at: new Date().toISOString(),
    });
    mocks.rpc.mockResolvedValueOnce({
      data: [row("r1", "Remote one"), row("r2", "Remote two")],
      error: null,
    });
    render(<CommandPalette />);
    await openPalette();
    searchFor("remote");
    const input = screen.getByRole("combobox", { name: "Command Menu" });
    await screen.findByRole("option", { name: /Remote two/ });
    // Deliberately highlight the second result.
    fireEvent.keyDown(input, { key: "ArrowDown" });
    await waitFor(() =>
      expect(screen.getByRole("option", { name: /Remote two/ })).toHaveAttribute("aria-selected", "true"),
    );

    let resolve!: (result: unknown) => void;
    mocks.rpc.mockImplementationOnce(() => new Promise((done) => {
      resolve = done;
    }));
    searchFor("zzzz");
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledTimes(2));
    resolve({ data: [], error: null });
    const create = await screen.findByRole("option", { name: /Create note/ });
    expect(create).toHaveAttribute("aria-selected", "false");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(mocks.createNote).not.toHaveBeenCalled();

    // Creation still works once the user deliberately moves to it.
    fireEvent.click(create);
    await waitFor(() => expect(mocks.createNote).toHaveBeenCalledExactlyOnceWith({
      title: "zzzz",
      markdown_body: "zzzz",
    }));
  });

});
