import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../../components/ui/tooltip";
import { NotesView } from "../../components/notes/NotesView";
import { prepareNoteDigest } from "../../components/notes/noteDigest";
import { NoteMarkdown } from "../../components/editor/sub-components/NoteMarkdown";
import { installHistoryScroll } from "../../lib/historyScroll";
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

  it.each([["a", "b"], ["b", "a"]])("refuses conflicting case-insensitive citations in %s/%s order", (first, second) => {
    const notes = [
      makeNote("a", "Trial A", "[Trial A][paper]\n\n[paper]: https://example.com/study-a"),
      makeNote("b", "Trial B", "[Trial B][Paper]\n\n[Paper]: https://example.com/study-b"),
    ];
    const result = prepareNoteDigest(notes, [first, second], "u1", 100000);
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("Expected conflicting citations to be rejected");
    expect(result.error).toContain("citation destinations");
  });

  it.each([["a", "b"], ["b", "a"]])("refuses an unresolved reference becoming another source's citation in %s/%s order", (first, second) => {
    const notes = [
      makeNote("a", "Unresolved", "[trial]"),
      makeNote("b", "Defined", "[trial]: https://example.com/b"),
    ];
    expect(prepareNoteDigest(notes, [first, second], "u1", 100000).ok).toBe(false);
  });

  it.each([["a", "b"], ["b", "a"]])("refuses an unmatched fence before another source or the final boundary in %s/%s order", (first, second) => {
    const notes = [makeNote("a", "Code", "~~~python\nprint(1)"), makeNote("b", "Prose", "**Result B**")];
    const result = prepareNoteDigest(notes, [first, second], "u1", 100000);
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("Expected unclosed fence to be rejected");
    expect(result.error).toContain("Close any open code blocks");
  });

  it("preserves unique references, inline URLs, closed fences and literal bracket examples", () => {
    const notes = [
      makeNote("a", "Trial A", "[Trial A][one]\n\n[one]: https://example.com/a\n\n~~~python\nprint('[one]: literal')\n~~~"),
      makeNote("b", "Trial B", "[Trial B][two]\n\n[two]: https://example.com/b\n\n[Direct](https://example.com/direct)"),
    ];
    const result = prepareNoteDigest(notes, ["a", "b"], "u1", 100000);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    for (const note of notes) expect(result.draft.body).toContain(note.markdown_body);
    render(<NoteMarkdown markdown={result.draft.body} />);
    expect(screen.getAllByRole("link", { name: "Trial A" }).map(link => link.getAttribute("href"))).toEqual(["/notes/a", "https://example.com/a"]);
    expect(screen.getAllByRole("link", { name: "Trial B" }).map(link => link.getAttribute("href"))).toEqual(["/notes/b", "https://example.com/b"]);
    expect(screen.getByRole("link", { name: "Direct" })).toHaveAttribute("href", "https://example.com/direct");
  });

  it("permits equivalent definition aliases but blocks conflicting footnotes", () => {
    const same = [makeNote("a", "A", "[A][id]\n\n[id]: https://example.com/same"), makeNote("b", "B", "[B][ID]\n\n[ID]: https://example.com/same")];
    expect(prepareNoteDigest(same, ["a", "b"], "u1", 100000).ok).toBe(true);
    const footnotes = [makeNote("a", "A", "First[^note]\n\n[^note]: A detail"), makeNote("b", "B", "Second[^note]\n\n[^note]: B detail")];
    expect(prepareNoteDigest(footnotes, ["a", "b"], "u1", 100000).ok).toBe(false);
  });

  it.each([["a", "b"], ["b", "a"]])("preserves duplicate Methods links as original-note anchors in %s/%s order", (first, second) => {
    const notes = [
      makeNote("a", "Source A", "## Methods\n\nA method\n\n[Jump A](#user-content-methods)"),
      makeNote("b", "Source B", "## Methods\n\nB method\n\n[Jump B](#user-content-methods)"),
    ];
    const before = JSON.stringify(notes);
    const result = prepareNoteDigest(notes, [first, second], "u1", 100000);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const edited = result.draft.body.replace("## Synthesis", "## Synthesis\n\n### Methods\n\nNew synthesis method");
    const preview = render(<NoteMarkdown markdown={edited} />);
    for (const id of ["a", "b"]) {
      const link = screen.getByRole("link", { name: "Jump " + id.toUpperCase() });
      expect(link).toHaveAttribute("href", "/notes/" + id + "#user-content-methods");
    }
    preview.unmount();
    for (const note of notes) {
      const original = render(<NoteMarkdown markdown={note.markdown_body} />);
      const target = document.getElementById("user-content-methods");
      expect(target?.textContent).toBe("Methods");
      expect(target?.nextElementSibling?.textContent).toBe(note.id.toUpperCase() + " method");
      original.unmount();
    }
    expect(JSON.stringify(notes)).toBe(before);
  });

  it("retargets repeated local slugs, generated digest headings and Unicode while preserving non-fragment text", () => {
    const notes = [
      makeNote("a", "A", "## Méthods\n\nFirst A\n\n## Sources\n\n[A sources](#user-content-sources)"),
      makeNote("b", "B", "## *Méthods*\n\nFirst B\n\n## Méthods\n\nSecond B\n\n[**B first**](<#m%C3%A9thods> \"title\")\n\n[B second](#user-content-m%C3%A9thods-1)\n\n[External](https://example.com/#user-content-m%C3%A9thods)\n\n`#user-content-méthods`"),
    ];
    const result = prepareNoteDigest(notes, ["a", "b"], "u1", 100000);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    render(<NoteMarkdown markdown={result.draft.body} />);
    expect(screen.getByRole("link", { name: "B first" })).toHaveAttribute("href", "/notes/b#user-content-m%C3%A9thods");
    expect(screen.getByRole("link", { name: "B second" })).toHaveAttribute("href", "/notes/b#user-content-m%C3%A9thods-1");
    expect(screen.getByRole("link", { name: "B first" })).toHaveAttribute("title", "title");
    expect(screen.getByRole("link", { name: "A sources" })).toHaveAttribute("href", "/notes/a#user-content-sources");
    expect(screen.getByRole("link", { name: "External" })).toHaveAttribute("href", "https://example.com/#user-content-m%C3%A9thods");
    expect(result.draft.body).toContain("`#user-content-méthods`");
  });

  it("retargets a unique reference definition and refuses a fragment that only resolves in another source", () => {
    const notes = [
      makeNote("a", "A", "## Methods\n\nA method"),
      makeNote("b", "B", "## Methods\n\nB method\n\n[Jump B][local]\n\n[local]: #user-content-methods \"original title\""),
    ];
    const result = prepareNoteDigest(notes, ["a", "b"], "u1", 100000);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);
    render(<NoteMarkdown markdown={result.draft.body} />);
    expect(screen.getByRole("link", { name: "Jump B" })).toHaveAttribute("href", "/notes/b#user-content-methods");
    expect(screen.getByRole("link", { name: "Jump B" })).toHaveAttribute("title", "original title");
    const unresolved = [notes[0]!, makeNote("b", "B", "[Unknown](#user-content-methods)")];
    expect(prepareNoteDigest(unresolved, ["a", "b"], "u1", 100000).ok).toBe(false);
    // Even an unresolved slug that is absent today can collide with a later
    // Synthesis edit. Refuse it instead of silently binding it to new text.
    expect(prepareNoteDigest([notes[0]!, makeNote("b", "B", "[Unknown](#new-section)")], ["a", "b"], "u1", 100000).ok).toBe(false);
  });

  it("does not rewrite sentinel, malformed or external fragments; rejects incompatible shared reference definitions", () => {
    const notes = [makeNote("a", "A", "## Methods\n\n[Empty](#)\n\n[Malformed](#%E0%A4)\n\n[Remote](https://example.com/#user-content-methods)"), makeNote("b", "B", "## Methods\n\n[B jump](#user-content-methods)")];
    const result = prepareNoteDigest(notes, ["a", "b"], "u1", 100000);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);
    expect(result.draft.body).toContain(notes[0]!.markdown_body);
    const refs = [makeNote("a", "A", "## Methods\n\n[A][local]\n\n[local]: #user-content-methods"), makeNote("b", "B", "## Methods\n\n[B][local]\n\n[local]: #user-content-methods")];
    expect(prepareNoteDigest(refs, ["a", "b"], "u1", 100000).ok).toBe(false);
  });

  it.each([["a", "b"], ["b", "a"]])("retargets bare line fragments to their source passage in %s/%s order, preserving explicit links", (first, second) => {
    const notes = [
      makeNote("a", "Study A", "A notes\n\nA methodology\n\n[A line](#L3)"),
      makeNote("b", "Study B", "B notes\r\n\r\nB methodology\r\n\r\n[B line](#%4C3)\r\n\r\n[Original B](/notes/b#L3)"),
    ];
    const original = JSON.stringify(notes);
    const result = prepareNoteDigest(notes, [first, second], "u1", 100000);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const edited = result.draft.body.replace("## Synthesis", "## Synthesis\n\nA synthesis finding.\nTwo more details.");
    const preview = render(<NoteMarkdown markdown={edited} />);
    for (const name of ["A", "B"]) {
      expect(screen.getByRole("link", { name: name + " line" })).toHaveAttribute("href", "/notes/" + name.toLowerCase() + "#L3");
    }
    expect(screen.getByRole("link", { name: "Original B" })).toHaveAttribute("href", "/notes/b#L3");
    preview.unmount();
    for (const note of notes) {
      const original = render(<NoteMarkdown markdown={note.markdown_body} />);
      expect(note.markdown_body.split(/\r\n?|\n/)[2]).toBe(note.id.toUpperCase() + " methodology");
      expect(document.querySelector('[data-line="3"]')?.textContent).toBe(note.id.toUpperCase() + " methodology");
      original.unmount();
    }
    expect(JSON.stringify(notes)).toBe(original);
  });

  it("retargets a source-line reference definition and rejects out-of-range source line links", () => {
    const notes = [makeNote("a", "A", "A method"), makeNote("b", "B", "B text\n\nB method\n\n[B line][local]\n\n[local]: #L3")];
    const result = prepareNoteDigest(notes, ["a", "b"], "u1", 100000);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);
    render(<NoteMarkdown markdown={result.draft.body} />);
    expect(screen.getByRole("link", { name: "B line" })).toHaveAttribute("href", "/notes/b#L3");
    expect(notes[1]!.markdown_body.split("\n")[2]).toBe("B method");
    expect(prepareNoteDigest([notes[0]!, makeNote("b", "B", "[Invalid](#L99999)")], ["a", "b"], "u1", 100000).ok).toBe(false);
  });

  it.each([["Study A", "Study B"], ["Study B", "Study A"]])("creates an edited digest with original heading and line destinations in %s/%s order", async (first, second) => {
    model.state.notes = [
      makeNote("a", "Study A", "## Methods\n\nA methodology\n\n[A heading](#user-content-methods)\n\n[A line](#L3)"),
      makeNote("b", "Study B", "## Methods\n\nB methodology\n\n[B heading][method]\n\n[method]: #methods\n\n[B line](#%4C3)\n\n[Original B](/notes/b#L3)"),
    ];
    const before = JSON.stringify(model.state.notes);
    createNote.mockResolvedValue(makeNote("new-digest", "Digest", "saved"));
    const view = mount();
    choose(first, second); prepare();
    const draft = (body() as HTMLTextAreaElement).value;
    expect(draft).toContain("Copied section and line links open the original source notes.");
    const edited = draft.replace("## Synthesis", "## Synthesis\n\n### Methods\n\nA synthesis finding.\nTwo more details.");
    fireEvent.change(body(), { target: { value: edited } });
    fireEvent.click(screen.getByRole("button", { name: "Create note" }));
    await waitFor(() => expect(createNote).toHaveBeenCalledTimes(1));
    expect(createNote).toHaveBeenCalledWith(expect.objectContaining({ markdown_body: edited }));
    expect(JSON.stringify(model.state.notes)).toBe(before);
    view.unmount();
    render(<NoteMarkdown markdown={edited} />);
    expect(screen.getByRole("link", { name: "A heading" })).toHaveAttribute("href", "/notes/a#user-content-methods");
    expect(screen.getByRole("link", { name: "B heading" })).toHaveAttribute("href", "/notes/b#user-content-methods");
    expect(screen.getByRole("link", { name: "A line" })).toHaveAttribute("href", "/notes/a#L3");
    expect(screen.getByRole("link", { name: "B line" })).toHaveAttribute("href", "/notes/b#L3");
    expect(screen.getByRole("link", { name: "Original B" })).toHaveAttribute("href", "/notes/b#L3");
  });

  it.each([["a", "b", false], ["b", "a", false], ["a", "b", true], ["b", "a", true]] as const)("preserves exact resolved heading IDs in %s/%s order, edited=%s", (first, second, edited) => {
    const notes = [
      makeNote("a", "Policy notes", "## Policy\n\nFIRST POLICY\n\n## User Content Policy\n\nSECOND POLICY\n\n## Methods\n\nMETHOD DETAILS\n\n[First](#user-content-policy)\n\n[Second](#user-content-user-content-policy)\n\n[Methods](#methods)\n\n[Second ref][second]\n\n[second]: #user-content-user-content-policy"),
      makeNote("b", "Other note", "Ordinary evidence"),
    ];
    const before = JSON.stringify(notes);
    const result = prepareNoteDigest(notes, [first, second], "u1", 100000);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);
    const markdown = edited ? result.draft.body.replace("## Synthesis", "## Synthesis\n\n### Policy\n\nNew synthesis") : result.draft.body;
    const digest = render(<NoteMarkdown markdown={markdown} />);
    const controls = [
      ["First", "user-content-policy", "FIRST POLICY"],
      ["Second", "user-content-user-content-policy", "SECOND POLICY"],
      ["Methods", "user-content-methods", "METHOD DETAILS"],
      ["Second ref", "user-content-user-content-policy", "SECOND POLICY"],
    ] as const;
    const destinations = controls.map(([name]) => screen.getByRole("link", { name }).getAttribute("href"));
    digest.unmount();
    const original = render(<main><NoteMarkdown markdown={notes[0]!.markdown_body} /></main>);
    const main = screen.getByRole("main");
    let frameId = 0;
    const frames = new Map<number, FrameRequestCallback>();
    const requestFrame = vi.spyOn(window, "requestAnimationFrame").mockImplementation(callback => {
      frames.set(++frameId, callback);
      return frameId;
    });
    const cancelFrame = vi.spyOn(window, "cancelAnimationFrame").mockImplementation(id => { frames.delete(id); });
    const step = () => {
      const pending = [...frames.values()];
      frames.clear();
      pending.forEach(run => run(0));
    };
    for (const heading of main.querySelectorAll<HTMLElement>("h2")) heading.scrollIntoView = vi.fn();
    try {
      for (const [i, [, id, text]] of controls.entries()) {
        const href = destinations[i]!;
        expect(href).toMatch(/^\/notes\/a#/);
        const target = document.getElementById(id);
        if (!target) throw new Error("Missing source heading");
        vi.mocked(target.scrollIntoView).mockClear();
        window.history.replaceState(null, "", href);
        const cleanup = installHistoryScroll(main);
        try {
          step(); step();
          expect(target.scrollIntoView).toHaveBeenCalledOnce();
          expect(document.activeElement).toBe(target);
          expect(target.nextElementSibling?.textContent).toBe(text);
        } finally { cleanup(); }
      }
      expect(destinations).toEqual(controls.map(([, id]) => "/notes/a#" + id));
      expect(JSON.stringify(notes)).toBe(before);
    } finally {
      requestFrame.mockRestore();
      cancelFrame.mockRestore();
      original.unmount();
      window.history.replaceState(null, "", "/notes");
    }
  });

  it("leaves existing draft and source notes unchanged if citations conflict", async () => {
    model.state.notes = [
      makeNote("a", "Methods", "[A][r]\n\n[r]: https://example.com/a"),
      makeNote("b", "Results", "[B][R]\n\n[R]: https://example.com/b"),
    ];
    const before = JSON.stringify(model.state.notes);
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Create new note" }));
    fireEvent.change(body(), { target: { value: "Keep this draft" } });
    choose("Methods", "Results"); prepare();
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(expect.stringContaining("citation destinations")));
    expect(body()).toHaveValue("Keep this draft");
    expect(createNote).not.toHaveBeenCalled();
    expect(JSON.stringify(model.state.notes)).toBe(before);
  });

  it("escapes a literal title, retains unique stable links and unmodified Markdown", () => {
    const notes = [makeNote("a", "A ](fake)\nline", "~~~\nraw\n~~~\n"), makeNote("b", "B", "Last  \n")];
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
