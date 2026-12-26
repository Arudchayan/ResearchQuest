import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../../components/ui/tooltip";
import { NotesView } from "../../components/notes/NotesView";
import { useNoteCompose } from "../../components/notes/useNoteCompose";
import type { Note } from "../../types/database";

const { createNote, setSelectedNote, navigateToView, owner } = vi.hoisted(() => ({
  owner: { id: "u1" },
  createNote: vi.fn(),
  setSelectedNote: vi.fn(),
  navigateToView: vi.fn(),
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), dismiss: vi.fn(), warning: vi.fn() } }));
vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getVirtualItems: () => Array.from({ length: count }, (_, i) => ({ index: i, key: i, size: 152, start: i * 152, lane: 0 })),
    getTotalSize: () => count * 152,
    measure: () => {},
  }),
}));
vi.mock("../../hooks/useNotes", () => ({
  NOTE_BODY_MAX_LENGTH: 100000,
  NOTE_TITLE_MAX_LENGTH: 255,
  useNotes: () => ({ notes: [], createNote, deleteNote: vi.fn(), restoreNote: vi.fn(), loading: false }),
}));
vi.mock("../../lib/softNavigation", () => ({ navigateToView, subscribeSoftNavigation: () => () => {} }));
vi.mock("../../store/appStore", () => {
  const state = { notes: [], selectedNote: null, setSelectedNote, user: owner, notesLoading: false };
  const useAppStore = Object.assign((selector: (snapshot: typeof state) => unknown) => selector(state), {
    getState: () => state, subscribe: () => () => {},
  });
  return { useAppStore };
});
vi.mock("../../components/editor/MarkdownEditor", () => ({
  MarkdownEditor: () => <div data-testid="markdown-editor">Editor</div>,
}));

function renderView() {
  return render(<TooltipProvider><NotesView /></TooltipProvider>);
}

const created: Note = {
  id: "n-new", user_id: "u1", title: "Hello", markdown_body: "Body #tag", tags: ["tag"],
  created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z",
};

describe("NotesView blank compose (#1138)", () => {
  beforeEach(() => {
    owner.id = "u1";
    vi.clearAllMocks();
    localStorage.clear();
    window.history.replaceState(null, "", "/notes");
  });

  it("opens an unsaved draft without storing a row, and Cancel leaves nothing behind", () => {
    renderView();
    fireEvent.click(screen.getByRole("button", { name: "Create new note" }));
    expect(screen.getByRole("form", { name: "New note draft" })).toBeInTheDocument();
    expect(createNote).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Create note" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("form", { name: "New note draft" })).not.toBeInTheDocument();
    expect(createNote).not.toHaveBeenCalled();
  });

  it("creates one note with the typed title, body and hashtags, then opens its link", async () => {
    createNote.mockResolvedValue(created);
    renderView();
    fireEvent.click(screen.getByRole("button", { name: "Create new note" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Title" }), { target: { value: "Hello" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Content (Markdown)" }), { target: { value: "Body #tag" } });
    fireEvent.click(screen.getByRole("button", { name: "Create note" }));

    await waitFor(() => expect(createNote).toHaveBeenCalledTimes(1));
    expect(createNote).toHaveBeenCalledWith({ title: "Hello", markdown_body: "Body #tag", tags: ["tag"] });
    await waitFor(() => expect(navigateToView).toHaveBeenCalledWith("notes", "/notes/n-new"));
    expect(setSelectedNote).toHaveBeenCalledWith(created);
    expect(screen.queryByRole("form", { name: "New note draft" })).not.toBeInTheDocument();
  });

  it("keeps the draft text when the create fails", async () => {
    createNote.mockResolvedValue(null);
    renderView();
    fireEvent.click(screen.getByRole("button", { name: "Create new note" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Content (Markdown)" }), { target: { value: "Keep me" } });
    fireEvent.click(screen.getByRole("button", { name: "Create note" }));
    await waitFor(() => expect(createNote).toHaveBeenCalled());
    expect(screen.getByRole("textbox", { name: "Content (Markdown)" })).toHaveValue("Keep me");
  });

  it("asks before discarding a draft that has text", async () => {
    renderView();
    fireEvent.click(screen.getByRole("button", { name: "Create new note" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Content (Markdown)" }), { target: { value: "Typed" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(await screen.findByRole("alertdialog")).toHaveTextContent("has not been created");
    expect(screen.getByRole("form", { name: "New note draft", hidden: true })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Discard draft" }));
    await waitFor(() => expect(screen.queryByRole("form", { name: "New note draft" })).not.toBeInTheDocument());
    expect(createNote).not.toHaveBeenCalled();
  });

  it("opens a template as an editable draft, and canceling it creates nothing (#1137)", () => {
    renderView();
    fireEvent.keyDown(screen.getByRole("button", { name: "New note from template or file" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "Lab template" }));
    const body = screen.getByRole("textbox", { name: "Content (Markdown)" });
    for (const heading of ["## Objective", "## Procedure", "## Results", "## Next steps"]) {
      expect((body as HTMLTextAreaElement).value).toContain(heading);
    }
    expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue("Lab notebook entry");
    // An untouched template has nothing to lose, so no prompt.
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("form", { name: "New note draft" })).not.toBeInTheDocument();
    expect(createNote).not.toHaveBeenCalled();
  });

  it("previews an imported file as plain text and writes nothing until confirmed (#1139)", async () => {
    const source = "# Imported\n\n<img src=x onerror=alert(1)>\n";
    renderView();
    fireEvent.change(screen.getByTestId("markdown-import-input"), {
      target: { files: [new File([source], "lab.md", { type: "text/markdown" })] },
    });
    const body = await screen.findByRole("textbox", { name: "Content (Markdown)" });
    expect(body).toHaveValue(source);
    expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue("Imported");
    expect(document.querySelector("img[onerror]")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(createNote).not.toHaveBeenCalled();
  });
});

describe("useNoteCompose draft safety (#1138)", () => {
  const options = {
    userId: "user-a", confirm: vi.fn(), createNote: vi.fn(), setSelectedNote: vi.fn(), openNote: vi.fn(), onDiscarded: vi.fn(),
  };

  it("sets an edited draft aside, not away, when a note is opened by link, and can resume it", async () => {
    const { result, rerender } = renderHook(
      ({ selectedNoteId }) => useNoteCompose({ ...options, selectedNoteId }),
      { initialProps: { selectedNoteId: undefined as string | undefined } },
    );
    await act(async () => { await result.current.startBlank(); });
    act(() => { result.current.setCompose({ ...result.current.compose!, body: "typed" }); });
    rerender({ selectedNoteId: "other" });
    expect(result.current.compose).toBeNull();
    expect(result.current.hasParkedDraft).toBe(true);

    act(() => { result.current.resumeDraft(); });
    rerender({ selectedNoteId: undefined });
    expect(result.current.compose?.body).toBe("typed");
  });
});

describe("stored new-note draft (#1138)", () => {
  const createNote = vi.fn(async () => ({ id: "new" }) as Note);
  const options = {
    confirm: vi.fn(async () => true), createNote, setSelectedNote: vi.fn(), openNote: vi.fn(),
    onDiscarded: vi.fn(), selectedNoteId: undefined,
  };
  const mount = (userId = "user-a") => {
    owner.id = userId;
    return renderHook((props) => useNoteCompose({ ...options, userId: props.userId }), { initialProps: { userId } });
  };
  const type = async (result: ReturnType<typeof mount>["result"]) => {
    await act(async () => { await result.current.startBlank(); });
    act(() => { result.current.setCompose({ ...result.current.compose!, body: "typed" }); });
  };
  const warns = () => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };

  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it("is offered again after an unmount, without a leave warning", async () => {
    const first = mount();
    await type(first.result);
    expect(warns()).toBe(false);
    first.unmount();

    const { result } = mount();
    expect(result.current.compose).toBeNull();
    expect(result.current.hasParkedDraft).toBe(true);
    act(() => { result.current.resumeDraft(); });
    expect(result.current.compose?.body).toBe("typed");
  });

  it.each([
    ["created", "commitCompose"],
    ["discarded", "cancelCompose"],
  ] as const)("is removed once %s", async (_name, action) => {
    const first = mount();
    await type(first.result);
    await act(async () => { await first.result.current[action](); });
    first.unmount();
    expect(mount().result.current.hasParkedDraft).toBe(false);
  });

  it("is never offered to another account", async () => {
    const first = mount();
    await type(first.result);
    first.rerender({ userId: "user-b" });
    expect(first.result.current.compose).toBeNull();
    expect(first.result.current.hasParkedDraft).toBe(false);
    first.unmount();
    expect(mount("user-b").result.current.hasParkedDraft).toBe(false);
    expect(mount("user-a").result.current.hasParkedDraft).toBe(true);
  });

  it("keeps working, and warns before leaving, when storage refuses the write", async () => {
    const setItem = vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    try {
      const { result } = mount();
      await type(result);
      expect(result.current.compose?.body).toBe("typed");
      expect(warns()).toBe(true);
    } finally {
      setItem.mockRestore();
    }
  });
});
