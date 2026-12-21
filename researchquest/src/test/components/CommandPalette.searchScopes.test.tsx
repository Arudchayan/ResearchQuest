import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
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

describe("CommandPalette workspace search scopes", () => {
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
    mockPapers = [
      { id: "p1", title: "Graph methods", publication_date: "2020-01-01", updated_at: "2026-01-01" },
      { id: "p2", title: "Graph survey", publication_date: "2015-01-01", updated_at: "2026-01-02" },
      { id: "p3", title: "Graph notes", updated_at: "2026-01-03" },
    ];
    mockIdeas = [];
    mockTasks = [
      { id: "t1", title: "Graph open", completed: false },
      { id: "t2", title: "Graph done", completed: true },
    ] as never;
    mocks.from.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      eq: mocks.eq.mockReturnThis(),
      regexIMatch: mocks.regexIMatch.mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      maybeSingle: mocks.maybeSingle,
    });
    mocks.maybeSingle.mockResolvedValue({ data: null, error: null });
    mocks.rpc.mockResolvedValue({ data: null, error: { message: "rpc down" } });
    useAppStore.setState({
      effectiveTheme: "light",
      setTheme: vi.fn(),
      user: { id: "test-user" } as never,
      tasks: [],
      topics: { "topic-1": { id: "topic-1", name: "Graph theory", user_id: "test-user" } as never },
    });
  });

  it("restricts to one type, sends the scope to the server and clears it", async () => {
    render(<CommandPalette />);
    await openPalette();
    searchFor("graph");
    const scope = await screen.findByRole("group", { name: "Search scope" });
    expect(within(scope).queryByRole("button", { name: "Clear scope" })).not.toBeInTheDocument();

    fireEvent.change(within(scope).getByRole("combobox", { name: "Search scope type" }), { target: { value: "paper" } });
    expect(await screen.findByRole("option", { name: /Graph methods/ })).toBeVisible();
    expect(screen.queryByRole("option", { name: /Graph open/ })).not.toBeInTheDocument();
    await waitFor(() => {
      expect(mocks.rpc).toHaveBeenLastCalledWith("global_search", expect.objectContaining({
        p_entity_types: ["paper"],
      }));
    });

    fireEvent.click(within(scope).getByRole("button", { name: "Clear scope" }));
    expect(await screen.findByRole("option", { name: /Graph open/ })).toBeVisible();
    expect(within(scope).queryByRole("button", { name: "Clear scope" })).not.toBeInTheDocument();
  });

  it("narrows tasks to open ones and papers to a year range, naming the undated rule", async () => {
    render(<CommandPalette />);
    await openPalette();
    searchFor("graph");
    const scope = await screen.findByRole("group", { name: "Search scope" });
    const type = within(scope).getByRole("combobox", { name: "Search scope type" });

    fireEvent.change(type, { target: { value: "open" } });
    expect(await screen.findByRole("option", { name: /Graph open/ })).toBeVisible();
    expect(screen.queryByRole("option", { name: /Graph done/ })).not.toBeInTheDocument();
    await waitFor(() => {
      expect(mocks.rpc).toHaveBeenLastCalledWith("global_search", expect.objectContaining({
        p_entity_types: ["task"],
        p_task_state: "open",
      }));
    });

    fireEvent.change(type, { target: { value: "paper" } });
    fireEvent.change(within(scope).getByRole("textbox", { name: "Published from year" }), { target: { value: "2019" } });
    fireEvent.change(within(scope).getByRole("textbox", { name: "Published to year" }), { target: { value: "2021" } });
    expect(await screen.findByRole("option", { name: /Graph methods/ })).toBeVisible();
    expect(screen.queryByRole("option", { name: /Graph survey|Graph notes/ })).not.toBeInTheDocument();
    expect(screen.getByText("Papers without a publication year are excluded.")).toBeVisible();
    await waitFor(() => {
      expect(mocks.rpc).toHaveBeenLastCalledWith("global_search", expect.objectContaining({
        p_published_from: 2019,
        p_published_to: 2021,
      }));
    });
  });

  it("orders recent first on request and lets only the server answer topic scopes", async () => {
    render(<CommandPalette />);
    await openPalette();
    searchFor("graph");
    const scope = await screen.findByRole("group", { name: "Search scope" });
    fireEvent.change(within(scope).getByRole("combobox", { name: "Search scope type" }), { target: { value: "paper" } });
    fireEvent.change(within(scope).getByRole("combobox", { name: "Sort results" }), { target: { value: "recent" } });
    const names = (await screen.findAllByRole("option", { name: /Graph (methods|survey|notes)/ }))
      .map((option) => option.textContent ?? "");
    expect(names.map((name) => name.replace(/paper$/, ""))).toEqual(["Graph notes", "Graph survey", "Graph methods"]);

    mocks.rpc.mockResolvedValue({
      data: [{ entity_type: "paper", entity_id: "p2", title: "Graph survey", snippet: "", rank: 1, updated_at: "2026-01-02" }],
      error: null,
    });
    fireEvent.change(within(scope).getByRole("combobox", { name: "Search within topic" }), { target: { value: "topic-1" } });
    expect(await screen.findByRole("option", { name: /Graph survey/ })).toBeVisible();
    expect(screen.queryByRole("option", { name: /Graph methods|Graph notes/ })).not.toBeInTheDocument();
    expect(mocks.rpc).toHaveBeenLastCalledWith("global_search", expect.objectContaining({
      p_topic_id: "topic-1",
      p_sort: "recent",
    }));
  });

  it("explains author and body matches from server rows", async () => {
    mocks.rpc.mockResolvedValue({
      data: [
        { entity_type: "paper", entity_id: "p1", title: "Graph methods", snippet: "", rank: 1, updated_at: "2026-01-01", matched_field: "author" },
        { entity_type: "paper", entity_id: "p2", title: "Graph survey", snippet: "…we study the graph…", rank: 0.5, updated_at: "2026-01-02", matched_field: "body" },
      ],
      error: null,
    });
    render(<CommandPalette />);
    await openPalette();
    searchFor("graph");
    expect(await screen.findByText("Author matched")).toBeVisible();
    expect(screen.getByText("Matched in text")).toBeVisible();
    expect(screen.getByText("…we study the graph…")).toBeVisible();
  });
});
