import { act, render, screen, fireEvent, waitFor, within } from "@testing-library/react";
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
    localStorage.clear();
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

  const row = (type: string, id: string, title: string, updated_at = "2026-01-01") => ({
    entity_type: type, entity_id: id, title, snippet: "", rank: 1, updated_at,
  });

  it("sends task-state and year scopes to the server and names the undated rule", async () => {
    render(<CommandPalette />);
    await openPalette();
    searchFor("graph");
    const scope = await screen.findByRole("group", { name: "Search scope" });
    const type = within(scope).getByRole("combobox", { name: "Search scope type" });

    mocks.rpc.mockResolvedValue({ data: [row("task", "t1", "Graph open")], error: null });
    fireEvent.change(type, { target: { value: "open" } });
    expect(await screen.findByRole("option", { name: /Graph open/ })).toBeVisible();
    expect(screen.queryByRole("option", { name: /Graph done/ })).not.toBeInTheDocument();
    expect(mocks.rpc).toHaveBeenLastCalledWith("global_search", expect.objectContaining({
      p_entity_types: ["task"],
      p_task_state: "open",
    }));

    mocks.rpc.mockResolvedValue({ data: [row("paper", "p1", "Graph methods")], error: null });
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

  it("sends the recency sort and topic scope, showing only server rows", async () => {
    render(<CommandPalette />);
    await openPalette();
    searchFor("graph");
    const scope = await screen.findByRole("group", { name: "Search scope" });
    mocks.rpc.mockResolvedValue({
      data: [row("paper", "p3", "Graph notes", "2026-01-03"), row("paper", "p2", "Graph survey", "2026-01-02")],
      error: null,
    });
    fireEvent.change(within(scope).getByRole("combobox", { name: "Sort results" }), { target: { value: "r" } });
    fireEvent.change(within(scope).getByRole("combobox", { name: "Search within topic" }), { target: { value: "topic-1" } });
    expect(await screen.findByRole("option", { name: /Graph notes/ })).toBeVisible();
    expect(screen.queryByRole("option", { name: /Graph methods/ })).not.toBeInTheDocument();
    expect(mocks.rpc).toHaveBeenLastCalledWith("global_search", expect.objectContaining({
      p_topic_id: "topic-1",
      p_sort: "recent",
    }));
  });

  it("saves named scopes, runs fresh results after remount, deletes and isolates the next account", async () => {
    const first = render(<CommandPalette />);
    await openPalette();
    searchFor("methods");
    const scope = screen.getByRole("group", { name: "Search scope" });
    fireEvent.change(within(scope).getByRole("combobox", { name: "Search scope type" }), { target: { value: "paper" } });
    fireEvent.change(within(scope).getByRole("combobox", { name: "Search within topic" }), { target: { value: "topic-1" } });
    fireEvent.change(within(scope).getByRole("combobox", { name: "Sort results" }), { target: { value: "r" } });
    fireEvent.change(within(scope).getByRole("textbox", { name: "Published from year" }), { target: { value: "2019" } });
    fireEvent.click(screen.getByText("Saved searches"));
    fireEvent.change(screen.getByRole("textbox", { name: "New saved search name" }), { target: { value: "Methods review" } });
    fireEvent.click(screen.getByRole("button", { name: "Save search" }));
    expect(screen.getByText("Search saved.")).toBeVisible();
    first.unmount();

    // New response, not a persisted result snapshot.
    mocks.rpc.mockResolvedValue({ data: [row("paper", "fresh", "Updated methods")], error: null });
    render(<CommandPalette />);
    await openPalette();
    fireEvent.click(screen.getByText("Saved searches"));
    fireEvent.change(screen.getByRole("combobox", { name: "Saved search" }), { target: { value: (screen.getByRole("option", { name: "Methods review" }) as HTMLOptionElement).value } });
    fireEvent.click(screen.getByRole("button", { name: "Run", exact: true }));
    expect(await screen.findByRole("option", { name: /Updated methods/ })).toBeVisible();
    expect(mocks.rpc).toHaveBeenLastCalledWith("global_search", expect.objectContaining({
      search_user_id: "test-user", search_query: "methods",
      p_entity_types: ["paper"], p_topic_id: "topic-1", p_published_from: 2019, p_sort: "recent",
    }));
    expect(screen.getByPlaceholderText("Type a command or search...")).toHaveValue("methods");
    act(() => useAppStore.setState({ user: { id: "other-account" } as never, topics: [] }));
    expect(screen.getByPlaceholderText("Type a command or search...")).toHaveValue("");
    fireEvent.click(screen.getByText("Saved searches"));
    expect(screen.queryByRole("option", { name: "Methods review" })).not.toBeInTheDocument();
    act(() => useAppStore.setState({ user: { id: "test-user" } as never }));
    fireEvent.click(screen.getByText("Saved searches"));
    fireEvent.change(screen.getByRole("combobox", { name: "Saved search" }), { target: { value: (screen.getByRole("option", { name: "Methods review" }) as HTMLOptionElement).value } });
    fireEvent.click(screen.getByRole("button", { name: "Delete", exact: true }));
    expect(screen.queryByRole("option", { name: "Methods review" })).not.toBeInTheDocument();
    expect(screen.getByText("Saved search deleted.")).toBeVisible();
  });

  it("does not send a departing account's debounced query as the next account", async () => {
    render(<CommandPalette />);
    await openPalette();
    searchFor("private-marker");
    act(() => useAppStore.setState({ user: { id: "other-account" } as never, topics: [] }));
    searchFor("public-marker");
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith("global_search", expect.objectContaining({
      search_user_id: "other-account", search_query: "public-marker",
    })));
    expect(mocks.rpc).not.toHaveBeenCalledWith("global_search", expect.objectContaining({
      search_user_id: "other-account", search_query: "private-marker",
    }));
  });

  it("ignores late results from a departing account", async () => {
    let finish!: (response: unknown) => void;
    mocks.rpc.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    render(<CommandPalette />);
    await openPalette();
    searchFor("private-marker");
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith("global_search", expect.objectContaining({
      search_user_id: "test-user", search_query: "private-marker",
    })));
    act(() => useAppStore.setState({ user: { id: "other-account" } as never, topics: [] }));
    mocks.rpc.mockResolvedValue({ data: [row("paper", "public", "Public current result")], error: null });
    searchFor("public-marker");
    expect(await screen.findByRole("option", { name: /Public current result/ })).toBeVisible();
    await act(async () => finish({ data: [row("paper", "private", "Private late result")], error: null }));
    expect(screen.queryByRole("option", { name: /Private late result/ })).not.toBeInTheDocument();
    expect(screen.getByRole("option", { name: /Public current result/ })).toBeVisible();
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
    expect(screen.getByText(fullText("…we study the graph…"))).toBeVisible();
  });
});
