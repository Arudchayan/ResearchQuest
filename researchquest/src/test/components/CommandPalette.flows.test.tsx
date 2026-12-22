import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { CommandPalette } from "../../components/layout/CommandPalette";
import { readRecentResults } from "../../lib/paletteRecents";
import { subscribeAddPaper } from "../../lib/paperShareTarget";
import { signOutOfWorkspace } from "../../lib/signOut";
import { useAppStore } from "../../store/appStore";
import { fullText } from "./fullText";

// Overflow, counts, recents, command aliases, create guarding and highlighting.
let mockNotes: Record<string, unknown>[] = [];
let mockPapers: Record<string, unknown>[] = [];
const mocks = vi.hoisted(() => ({
  createNote: vi.fn(),
  createIdea: vi.fn(),
  createTask: vi.fn(),
  rpc: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock("../../hooks/useNotes", () => ({
  useNotes: () => ({ notes: mockNotes, createNote: mocks.createNote }),
}));
vi.mock("../../hooks/usePapers", () => ({ usePapers: () => ({ papers: mockPapers }) }));
vi.mock("../../hooks/useIdeas", () => ({
  useIdeas: () => ({ ideas: [], createIdea: mocks.createIdea }),
}));
vi.mock("../../hooks/useTasks", () => ({
  useTasks: () => ({ tasks: [], createTask: mocks.createTask }),
}));
vi.mock("../../lib/supabase", () => ({
  supabase: { rpc: mocks.rpc, auth: { signOut: mocks.signOut } },
  isDemoMode: true,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const note = (id: string, title: string) => ({ id, title, markdown_body: "" });
const row = (id: string, title: string, extra: object = {}) => ({
  entity_type: "note", entity_id: id, title, snippet: "", rank: 1, updated_at: "2026-01-01", ...extra,
});

async function openPalette() {
  fireEvent.keyDown(document, { key: "k", metaKey: true });
  return await screen.findByRole("combobox", { name: "Command Menu" });
}
const type = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
const option = (name: string | RegExp) => screen.getByRole("option", { name });
const statusTexts = () => screen.getAllByRole("status").map((status) => status.textContent);
const activeOption = (input: HTMLElement) =>
  document.getElementById(input.getAttribute("aria-activedescendant") ?? "");

describe("Command palette flows", () => {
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
    mockPapers = [];
    mocks.rpc.mockResolvedValue({ data: [], error: null });
    mocks.signOut.mockResolvedValue({ error: null });
    useAppStore.setState({
      user: { id: "user-1" } as never,
      topics: {},
      setSelectedNote: vi.fn(),
    });
  });

  it("bounds quick results, announces the count and reveals the 70th on request", async () => {
    mockNotes = Array.from({ length: 70 }, (_, index) => note(`n-${index + 1}`, `Survey ${index + 1}`));
    render(<CommandPalette />);
    const input = await openPalette();
    type(input, "Survey");

    await waitFor(() => expect(statusTexts()).toContain("70 results, showing 20."));
    expect(screen.getAllByRole("option", { name: /^Survey \d+/ })).toHaveLength(20);

    fireEvent.click(option("Show all 70 results"));

    expect(screen.getAllByRole("option", { name: /^Survey \d+/ })).toHaveLength(70);
    expect(option(/^Survey 70/)).toBeInTheDocument();
    expect(input).toHaveValue("Survey");
    expect(statusTexts()).toContain("70 results.");
    expect(option(/^Survey 21/)).toHaveAttribute("aria-selected", "true");
  });

  it("asks the server for one more row than it reveals and recounts per facet", async () => {
    mocks.rpc.mockImplementation((_name, args) => Promise.resolve({
      data: Array.from({ length: args.p_entity_types ? 35 : 101 }, (_, i) => row(`s-${i}`, `Hit ${i}`)),
      error: null,
    }));
    render(<CommandPalette />);
    const input = await openPalette();
    type(input, "Hit");

    await waitFor(() => expect(statusTexts()).toContain("100+ results, showing 20."));
    expect(mocks.rpc).toHaveBeenLastCalledWith("global_search", expect.objectContaining({ limit_count: 101 }));
    fireEvent.change(screen.getByRole("combobox", { name: "Search scope type" }), { target: { value: "note" } });
    await waitFor(() => expect(statusTexts()).toContain("35 results in this scope, showing 20."));
  });

  it("drops malformed server rows and still opens the valid one", async () => {
    mocks.rpc.mockResolvedValue({
      data: [
        row("x-1", "Zed mystery", { entity_type: "grant" }),
        row("../bad id", "Zed traversal"),
        { ...row("x-2", "Zed object title"), title: {} },
        null,
        row("paper-7", "Zed paper", { entity_type: "paper" }),
      ],
      error: null,
    });
    useAppStore.setState({ setSelectedPaper: vi.fn() });
    render(<CommandPalette />);
    type(await openPalette(), "Zed");

    await waitFor(() => expect(statusTexts()).toContain("1 result."));
    expect(screen.queryByRole("option", { name: /mystery|traversal|object/ })).not.toBeInTheDocument();
    fireEvent.click(option(/^Zed paper/));
    expect(window.location.pathname).toBe("/papers/paper-7");
  });

  it("highlights real matches as text and never builds markup", async () => {
    mocks.rpc.mockResolvedValue({
      data: [row("n-1", "Result, so far", { snippet: "<img src=x> so far, <b>bold</b>" })],
      error: null,
    });
    render(<CommandPalette />);
    type(await openPalette(), '"so far,"');

    const snippet = await screen.findByText(fullText("<img src=x> so far, <b>bold</b>"));
    expect(document.querySelector("[cmdk-list] img, [cmdk-list] b")).toBeNull();
    expect(Array.from(snippet.querySelectorAll("mark"), (mark) => mark.textContent)).toEqual(["so far,"]);
  });

  it("keeps the focused combobox pointing at the highlighted option", async () => {
    mockNotes = [note("n-1", "Alpha local")];
    let settle!: (value: unknown) => void;
    mocks.rpc.mockReturnValue(new Promise((resolve) => { settle = resolve; }));
    render(<CommandPalette />);
    const input = await openPalette();
    type(input, "Alpha");
    await waitFor(() => expect(activeOption(input)).toBe(option(/^Alpha local/)));

    await waitFor(() => expect(mocks.rpc).toHaveBeenCalled());
    await act(async () => settle({ data: [row("n-9", "Alpha remote")], error: null }));
    await waitFor(() => expect(activeOption(input)).toBe(option(/^Alpha remote/)));

    fireEvent.keyDown(input, { key: "ArrowDown" });
    await waitFor(() => expect(activeOption(input)).toBe(option(/^Alpha local/)));
    expect(activeOption(input)).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(input, { key: "ArrowUp" });
    await waitFor(() => expect(activeOption(input)).toBe(option(/^Alpha remote/)));
  });

  it("offers a command by its synonym without displacing a saved match", async () => {
    mockNotes = [note("n-1", "Bibliography")];
    render(<CommandPalette />);
    const input = await openPalette();
    type(input, "bibliography");

    expect(option("Go to Papers")).toBeInTheDocument();
    await waitFor(() => expect(activeOption(input)).toBe(option(/^Bibliography/)));
    expect(mocks.rpc.mock.calls.every(([, args]) => args.search_query === "bibliography")).toBe(true);
  });

  it("remembers opened results only after opt-in, newest first, and forgets on sign-out", async () => {
    mockNotes = [note("n-1", "First"), note("n-2", "Second"), note("n-3", "Third")];
    render(<CommandPalette />);
    const open = async (title: string) => {
      const input = await openPalette();
      type(input, title);
      fireEvent.click(option(new RegExp(`^${title}`)));
    };
    const recentTitles = () => Array.from(
      document.querySelectorAll('[data-value^="recent:"] span:first-child'),
      (span) => span.textContent,
    );

    await open("First");
    expect(readRecentResults("user-1")).toBeNull();

    await openPalette();
    fireEvent.click(option("Remember recent results"));
    fireEvent.keyDown(document, { key: "k", metaKey: true });
    for (const title of ["First", "Second", "Third"]) await open(title);
    expect(readRecentResults("user-1")).toEqual(["note:n-3", "note:n-2", "note:n-1"]);
    expect(readRecentResults("user-2")).toBeNull();

    await openPalette();
    expect(recentTitles()).toEqual(["Third", "Second", "First"]);
    fireEvent.click(option("Clear recent results"));
    expect(recentTitles()).toEqual([]);
    expect(readRecentResults("user-1")).toEqual([]);
    fireEvent.keyDown(document, { key: "k", metaKey: true });

    await open("Second");
    await signOutOfWorkspace("user-1");
    expect(readRecentResults("user-1")).toEqual([]);
  });

  it("creates once while pending and keeps the title for a retry after failure", async () => {
    let settle!: (value: unknown) => void;
    mocks.createNote.mockReturnValue(new Promise((resolve) => { settle = resolve; }));
    render(<CommandPalette />);
    const input = await openPalette();
    type(input, "Fresh idea");
    const create = () => fireEvent.click(option(/^Create note/));

    create();
    create();
    expect(mocks.createNote).toHaveBeenCalledTimes(1);
    expect(statusTexts()).toContain("Creating note…");

    await act(async () => settle(null));
    expect(input).toHaveValue("Fresh idea");
    expect(statusTexts().join()).toContain("Could not create the note. Your text is kept");

    mocks.createNote.mockResolvedValue(note("n-new", "Fresh idea"));
    create();
    await waitFor(() => expect(screen.queryByRole("combobox")).not.toBeInTheDocument());
    expect(mocks.createNote).toHaveBeenCalledTimes(2);
    expect(mocks.createNote).toHaveBeenLastCalledWith({ title: "Fresh idea", markdown_body: "Fresh idea" });
    expect(window.location.pathname).toBe("/notes/n-new");
  });

  it("asks the Papers view for its composer without creating a paper", async () => {
    render(<CommandPalette />);
    await openPalette();
    fireEvent.click(option("Add Paper…"));

    const open = vi.fn();
    subscribeAddPaper(open)();
    subscribeAddPaper(open)();
    expect(open).toHaveBeenCalledTimes(1);
    expect(window.location.pathname).toBe("/papers");
    expect(mocks.createNote).not.toHaveBeenCalled();
  });
});
