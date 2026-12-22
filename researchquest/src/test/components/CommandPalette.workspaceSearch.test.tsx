import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import {
  vi,
  describe,
  it,
  expect,
  beforeEach,
  beforeAll,
  afterAll,
} from "vitest";
import { CommandPalette } from "../../components/layout/CommandPalette";
import { useAppStore } from "../../store/appStore";

// Workspace search behaviour: degraded/limited mode, phrase and token matching,
// tag/author indicators, local merges and the searching state.
let mockNotes: Record<string, unknown>[] = [{ id: "1", title: "Test Note", markdown_body: "" }];
let mockPapers: Record<string, unknown>[] = [{ id: "1", title: "Test Paper" }];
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

describe("CommandPalette workspace search", () => {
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
    mockNotes = [];
    mockPapers = [];
    mockIdeas = [];
    mockTasks = [];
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
    mocks.rpc.mockResolvedValue({ data: null, error: { message: "rpc down" } });
    mocks.createNote.mockResolvedValue({ id: "note-new", title: "Untitled Note" });
    useAppStore.setState({
      effectiveTheme: "light",
      setTheme: vi.fn(),
      setCurrentView: vi.fn(),
      setSelectedNote: vi.fn(),
      setSelectedPaper: vi.fn(),
      setSelectedIdea: vi.fn(),
      user: { id: "test-user" } as never,
      tasks: [],
      topics: {},
    });
  });

  it("matches reordered title tokens below exact matches without unrelated single-token rows", async () => {
    mockPapers = [
      { id: "p1", title: "Survey of Bayesian Methods" },
      { id: "p2", title: "Methods for Cooking" },
      { id: "p3", title: "A Survey of Lakes" },
    ];
    mockNotes = [{ id: "n1", title: "methods survey", markdown_body: "" }];
    render(<CommandPalette />);
    await openPalette();
    searchFor("methods survey");

    const options = await screen.findAllByRole("option", { name: /Survey|methods survey/i });
    const names = options.map((option) => option.textContent ?? "");
    expect(names[0]).toMatch(/^methods survey/);
    expect(names[1]).toMatch(/^Survey of Bayesian Methods/);
    expect(screen.queryByText("Methods for Cooking")).not.toBeInTheDocument();
    expect(screen.queryByText("A Survey of Lakes")).not.toBeInTheDocument();
  });

  it("returns only the note with the exact quoted phrase in degraded mode", async () => {
    mockNotes = [
      { id: "n1", title: "Interview log", markdown_body: "Participants described a tipping point in March." },
      { id: "n2", title: "Other log", markdown_body: "The point was a tipping scale, not a point of no return." },
    ];
    render(<CommandPalette />);
    await openPalette();
    searchFor('"tipping point"');

    expect(await screen.findByRole("option", { name: /Interview log/ })).toBeVisible();
    expect(screen.getByText("Exact phrase matched in text")).toBeVisible();
    expect(screen.queryByRole("option", { name: /Other log/ })).not.toBeInTheDocument();
  });

  it("matches literal whole-word phrases in one field in degraded mode", async () => {
    mockNotes = [
      { id: "exact", title: "Observation log", markdown_body: "The (FIELD\n note) is filed." },
      { id: "substring", title: "battlefield notebook", markdown_body: "" },
      { id: "partial", title: "Other entry", markdown_body: "A field notebook is filed." },
      { id: "split", title: "Survey field", markdown_body: "Note arrived." },
      { id: "hyphen", title: "Follow-up memo", markdown_body: "The field-note is filed." },
    ];
    render(<CommandPalette />);
    await openPalette();

    searchFor('"field note"');
    expect(await screen.findByRole("option", { name: /Observation log/ })).toBeVisible();
    expect(screen.queryByRole("option", { name: /battlefield notebook|Other entry|Survey field|Follow-up memo/ })).not.toBeInTheDocument();

    searchFor('"field-note"');
    expect(await screen.findByRole("option", { name: /Follow-up memo/ })).toBeVisible();
    expect(screen.queryByRole("option", { name: /Observation log/ })).not.toBeInTheDocument();
  });

  it("finds notes by an exact saved tag and says the tag matched", async () => {
    mockNotes = [
      { id: "n1", title: "Site visit A", markdown_body: "", tags: ["Fieldwork"] },
      { id: "n2", title: "Interview B", markdown_body: "", tags: ["fieldwork", "draft"] },
      { id: "n3", title: "Reading C", markdown_body: "", tags: ["fieldworkers"] },
    ];
    render(<CommandPalette />);
    await openPalette();
    searchFor("fieldwork");

    expect(await screen.findByRole("option", { name: /Site visit A/ })).toBeVisible();
    expect(screen.getByRole("option", { name: /Interview B/ })).toBeVisible();
    expect(screen.getAllByText("Tag matched")).toHaveLength(2);
    expect(screen.queryByRole("option", { name: /Reading C/ })).not.toBeInTheDocument();
  });

  it("matches a loaded paper's author when the RPC is unavailable", async () => {
    mockPapers = [
      { id: "p1", title: "Deep Residual Learning", authors: ["Kaiming He", "Xiangyu Zhang"] },
      { id: "p2", title: "Unrelated Work", authors: ["Someone Else"] },
    ];
    render(<CommandPalette />);
    await openPalette();
    searchFor("Zhang");

    const hit = await screen.findByRole("option", { name: /Deep Residual Learning/ });
    expect(hit).toHaveTextContent("Author matched");
    expect(screen.queryByRole("option", { name: /Unrelated Work/ })).not.toBeInTheDocument();
  });

  it("keeps a locally cached note the delayed remote snapshot lacks, exactly once", async () => {
    mockNotes = [
      { id: "n-local", title: "Fresh lagoon sketch", markdown_body: "" },
      { id: "n-both", title: "Lagoon survey", markdown_body: "" },
    ];
    mockIdeas = [{ id: "i-local", title: "Lagoon idea" }];
    mockPapers = [{ id: "p-local", title: "Lagoon paper" }];
    let resolve!: (result: unknown) => void;
    mocks.rpc.mockImplementationOnce(() => new Promise((done) => {
      resolve = done;
    }));
    render(<CommandPalette />);
    await openPalette();
    searchFor("lagoon");
    expect(screen.getByRole("option", { name: /Fresh lagoon sketch/ })).toBeVisible();
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalled());

    resolve({
      data: [{
        entity_type: "note",
        entity_id: "n-both",
        title: "Lagoon survey",
        snippet: "server snippet",
        rank: 1,
        updated_at: new Date().toISOString(),
      }],
      error: null,
    });
    expect(await screen.findByText("server snippet")).toBeVisible();
    expect(screen.getAllByRole("option", { name: /Fresh lagoon sketch/ })).toHaveLength(1);
    expect(screen.getAllByRole("option", { name: /Lagoon survey/ })).toHaveLength(1);
    expect(screen.getByRole("option", { name: /Lagoon idea/ })).toBeVisible();
    expect(screen.getByRole("option", { name: /Lagoon paper/ })).toBeVisible();
  });

  it("announces searching, not No results, until a delayed body-only search settles", async () => {
    let resolve!: (result: unknown) => void;
    mocks.rpc.mockImplementationOnce(() => new Promise((done) => {
      resolve = done;
    }));
    render(<CommandPalette />);
    await openPalette();
    searchFor("zebrafinch");

    expect(screen.getByRole("status")).toHaveTextContent("Searching your workspace");
    expect(screen.queryByText("No results found.")).not.toBeInTheDocument();
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalled());
    expect(screen.queryByText("No results found.")).not.toBeInTheDocument();

    resolve({
      data: [{
        entity_type: "note",
        entity_id: "body-only",
        title: "Field log",
        snippet: "saw a zebrafinch",
        rank: 1,
        updated_at: new Date().toISOString(),
      }],
      error: null,
    });
    expect(await screen.findByRole("option", { name: /Field log/ })).toBeVisible();
    expect(screen.queryByText("Searching your workspace…")).not.toBeInTheDocument();
  });

  it("clears the searching state once an empty search settles", async () => {
    mocks.rpc.mockResolvedValue({ data: [], error: null });
    render(<CommandPalette />);
    await openPalette();
    searchFor("zebrafinch");
    expect(screen.getByText("Searching your workspace…")).toBeVisible();
    await waitFor(() =>
      expect(screen.queryByText("Searching your workspace…")).not.toBeInTheDocument(),
    );
    // The live region empties: there is nothing left to announce.
    await waitFor(() =>
      expect(screen.getAllByRole("status").map((status) => status.textContent))
        .toEqual([""]),
    );
  });

  it("labels degraded results as limited and retries a failed search", async () => {
    mockNotes = [{ id: "n1", title: "Marsh notes", markdown_body: "" }];
    render(<CommandPalette />);
    await openPalette();
    searchFor("marsh");

    expect(await screen.findByText(/Limited results/)).toBeVisible();
    expect(screen.getByRole("option", { name: /Marsh notes/ })).toBeVisible();

    mocks.rpc.mockResolvedValueOnce({ data: [], error: null });
    fireEvent.click(screen.getByRole("button", { name: "Retry search" }));
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText(/Limited results/)).not.toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Retry search" })).not.toBeInTheDocument();
  });

  it("does not show the limited label when the search succeeds with no account matches", async () => {
    mocks.rpc.mockResolvedValue({ data: [], error: null });
    render(<CommandPalette />);
    await openPalette();
    searchFor("marsh");
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.queryByText("Searching your workspace…")).not.toBeInTheDocument(),
    );
    expect(screen.queryByText(/Limited results/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry search" })).not.toBeInTheDocument();
  });
});
