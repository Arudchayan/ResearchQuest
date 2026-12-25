import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../../components/ui/tooltip";
import { NotesView } from "../../components/notes/NotesView";
import { prepareNoteDigest } from "../../components/notes/noteDigest";
import { noteLinkPassages } from "../../utils/noteLinks";
import type { Note } from "../../types/database";

type ModelState = { user: { id: string }; notes: Note[]; selectedNote: Note | null; setSelectedNote: (note: Note | null) => void };

const { createNote, setSelectedNote, navigateToView, toastError, model } = vi.hoisted(() => ({
  createNote: vi.fn(), setSelectedNote: vi.fn(), navigateToView: vi.fn(), toastError: vi.fn(),
  model: { state: {} as ModelState, listeners: new Set<(next: ModelState, previous: ModelState) => void>() },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: toastError, dismiss: vi.fn(), warning: vi.fn() } }));
vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getVirtualItems: () => Array.from({ length: count }, (_, i) => ({ index: i, key: i, size: 152, start: i * 152, lane: 0 })),
    getTotalSize: () => count * 152, measure: () => {}, measureElement: () => {},
  }),
}));
vi.mock("../../hooks/useNotes", () => ({
  NOTE_BODY_MAX_LENGTH: 100000, NOTE_TITLE_MAX_LENGTH: 255,
  useNotes: () => ({ notes: model.state.notes, createNote, deleteNote: vi.fn(), restoreNote: vi.fn(), archiveNote: vi.fn(), unarchiveNote: vi.fn(), loading: false }),
}));
vi.mock("../../store/appStore", () => ({
  useAppStore: Object.assign((selector: (state: typeof model.state) => unknown) => selector(model.state), {
    getState: () => model.state,
    subscribe: (listener: (next: typeof model.state, previous: typeof model.state) => void) => {
      model.listeners.add(listener);
      return () => model.listeners.delete(listener);
    },
  }),
}));
vi.mock("../../lib/softNavigation", () => ({ navigateToView, subscribeSoftNavigation: () => () => {} }));
vi.mock("../../hooks/useUndoDelete", () => ({ useUndoDelete: () => ({ handleDeleteWithUndo: vi.fn() }) }));
vi.mock("../../store/routeLookupStore", () => ({ useRouteLookupStore: () => false }));
vi.mock("../../components/notes/useNotesRouteSync", () => ({ useNotesRouteSync: () => {} }));
vi.mock("../../components/layout/SyncErrorNotice", () => ({ SyncErrorNotice: () => null }));
vi.mock("../../components/ui/LibraryLoadOlder", () => ({ LibraryLoadOlder: () => null }));
vi.mock("../../components/offline/OfflinePins", () => ({ PinOffline: () => null }));
vi.mock("../../components/editor/EditorPlaceholder", () => ({ EditorPlaceholder: () => null }));
vi.mock("../../utils/export", () => ({ convertNotesToCSV: vi.fn(), convertNotesToJSON: vi.fn(), convertNotesToMarkdown: vi.fn(), downloadFile: vi.fn() }));
vi.mock("../../components/editor/MarkdownEditor", () => ({ MarkdownEditor: () => <div>Editor</div> }));

const makeNote = (id: string, title: string, markdown_body: string, user_id = "u1"): Note => ({
  id, title, markdown_body, user_id, tags: [], created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z",
});
const seed = () => [makeNote("a", "Methods", "# First\n\nExact A  \n"), makeNote("b", "Results", "Exact B\n"), makeNote("c", "Discussion", "**Exact C**"), makeNote("d", "Unselected", "DO NOT COPY")];
function switchState(patch: Partial<typeof model.state>) {
  const previous = model.state;
  model.state = { ...previous, ...patch };
  model.listeners.forEach((listener) => listener(model.state, previous));
}
function mount() { return render(<TooltipProvider><NotesView /></TooltipProvider>); }
function choose(...labels: string[]) {
  for (const label of labels) fireEvent.click(screen.getByRole("checkbox", { name: `Select ${label} for export` }));
}
function prepare(count = 2) { fireEvent.click(screen.getByRole("button", { name: `Prepare digest (${count} notes)` })); }
function body() { return screen.getByRole("textbox", { name: "Content (Markdown)" }); }

describe("Selected-note research digest (#1146)", () => {
  beforeEach(() => {
    vi.clearAllMocks(); localStorage.clear(); model.listeners.clear();
    model.state = { user: { id: "u1" }, notes: seed(), selectedNote: null, setSelectedNote };
    window.history.replaceState(null, "", "/notes");
  });

  it("uses the explicit cross-filter selection, opens an editable unsaved draft, and creates exactly one new note", async () => {
    const snapshot = JSON.stringify(model.state.notes);
    createNote.mockResolvedValue(makeNote("new-digest", "Weekly synthesis", "saved"));
    mount(); choose("Methods", "Results", "Discussion");
    fireEvent.change(screen.getByRole("searchbox", { name: "Search notes" }), { target: { value: "Methods" } });
    prepare(3);
    expect(createNote).not.toHaveBeenCalled();
    expect(screen.getByRole("textbox", { name: "Title" })).toHaveFocus();
    const draft = (body() as HTMLTextAreaElement).value;
    for (const note of model.state.notes.slice(0, 3)) {
      expect(draft).toContain(note.markdown_body);
      expect(noteLinkPassages(draft, note.id)).toHaveLength(1);
    }
    expect(draft).not.toContain("DO NOT COPY");
    fireEvent.change(screen.getByRole("textbox", { name: "Title" }), { target: { value: "Weekly synthesis" } });
    fireEvent.change(body(), { target: { value: draft + "\nMy synthesis" } });
    fireEvent.click(screen.getByRole("button", { name: "Create note" }));
    await waitFor(() => expect(createNote).toHaveBeenCalledTimes(1));
    expect(createNote).toHaveBeenCalledWith(expect.objectContaining({ title: "Weekly synthesis", markdown_body: draft + "\nMy synthesis" }));
    expect(JSON.stringify(model.state.notes)).toBe(snapshot);
    await waitFor(() => expect(navigateToView).toHaveBeenCalledWith("notes", "/notes/new-digest"));
  });

  it("cancel writes nothing and a failed create keeps the edited digest", async () => {
    createNote.mockResolvedValue(null);
    mount(); choose("Methods", "Results"); prepare();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(createNote).not.toHaveBeenCalled();
    await act(async () => {});
    prepare();
    const edited = (body() as HTMLTextAreaElement).value + "\nKeep this";
    fireEvent.change(body(), { target: { value: edited } });
    fireEvent.click(screen.getByRole("button", { name: "Create note" }));
    await waitFor(() => expect(createNote).toHaveBeenCalledTimes(1));
    expect(body()).toHaveValue(edited);
  });

  it("does not replace an edited draft when confirmation is declined", async () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Create new note" }));
    fireEvent.change(body(), { target: { value: "Existing draft" } });
    choose("Methods", "Results"); prepare();
    expect(await screen.findByRole("alertdialog")).toHaveTextContent("Starting another one discards it");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(body()).toHaveValue("Existing draft"));
    expect(createNote).not.toHaveBeenCalled();
  });

  it("rejects owner A→B→A while replacement is pending even with no intervening render", async () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Create new note" }));
    fireEvent.change(body(), { target: { value: "Original draft" } });
    choose("Methods", "Results"); prepare();
    await screen.findByRole("alertdialog");
    act(() => { switchState({ user: { id: "u2" } }); switchState({ user: { id: "u1" } }); });
    fireEvent.click(screen.getByRole("button", { name: "Replace draft" }));
    await waitFor(() => expect(body()).toHaveValue("Original draft"));
    expect(createNote).not.toHaveBeenCalled();
  });

  it("rejects changed sources at the replacement boundary", async () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Create new note" }));
    fireEvent.change(body(), { target: { value: "Original draft" } });
    choose("Methods", "Results"); prepare();
    await screen.findByRole("alertdialog");
    switchState({ notes: model.state.notes.map((note) => note.id === "a" ? { ...note, markdown_body: "new source text" } : note) });
    fireEvent.click(screen.getByRole("button", { name: "Replace draft" }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(expect.stringContaining("selected note changed")));
    expect(body()).toHaveValue("Original draft");
  });

  it("clears selections on an account change and unsubscribes an abandoned confirmation", async () => {
    const view = mount();
    choose("Methods", "Results");
    switchState({ user: { id: "u2" }, notes: [makeNote("a", "New owner A", "private A", "u2"), makeNote("b", "New owner B", "private B", "u2")] });
    view.rerender(<TooltipProvider><NotesView /></TooltipProvider>);
    expect(screen.queryByRole("button", { name: /Prepare digest/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Create new note" }));
    fireEvent.change(body(), { target: { value: "Existing draft" } });
    choose("New owner A", "New owner B"); prepare();
    await screen.findByRole("alertdialog");
    expect(model.listeners.size).toBe(1);
    view.unmount();
    expect(model.listeners.size).toBe(0);
    expect(createNote).not.toHaveBeenCalled();
  });

  it("rejects an unavailable, foreign, over-limit or malformed source without truncating", () => {
    const notes = [makeNote("a", "A", "x"), makeNote("b", "B", "y", "u2"), makeNote("c", "C", "z".repeat(100000)), makeNote("unsafe)id", "unsafe", "x")];
    for (const ids of [["a", "b"], ["a", "absent"], ["a", "c"], ["a", "unsafe)id"], ["a", "a"]]) {
      expect(prepareNoteDigest(notes, ids, "u1", 100000).ok).toBe(false);
    }
    expect(prepareNoteDigest(notes, ["a", "c"], undefined, 200000).ok).toBe(false);
  });

  it("escapes a literal title, retains unique stable links and unmodified Markdown", () => {
    const notes = [makeNote("a", "A ](fake)\nline", "~~~\nraw\n"), makeNote("b", "B", "Last  \n")];
    const result = prepareNoteDigest(notes, ["b", "a", "b"], "u1", 100000);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.draft.body).toContain("A \\]\\(fake\\) line");
    expect(result.draft.body.indexOf("/notes/b")).toBeLessThan(result.draft.body.indexOf("/notes/a"));
    expect(noteLinkPassages(result.draft.body, "a")).toHaveLength(1);
    expect(noteLinkPassages(result.draft.body, "b")).toHaveLength(1);
    for (const note of notes) expect(result.draft.body).toContain(note.markdown_body);
  });
});
