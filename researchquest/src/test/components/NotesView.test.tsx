import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";

import { NotesView } from "../../components/notes/NotesView";
import { TooltipProvider } from "../../components/ui/tooltip";
import { useAppStore } from "../../store/appStore";
import type { Note } from "../../types/database";
import { downloadFile } from "../../utils/export";
import { chooseFromMenu } from "../mocks/menu";

const { deleteNote, archiveNote, useNotesState } = vi.hoisted(() => ({
  deleteNote: vi.fn(),
  archiveNote: vi.fn().mockResolvedValue(true),
  useNotesState: { loading: false },
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn(), dismiss: vi.fn(), warning: vi.fn() }) }));
vi.mock("../../utils/export", async (original) => ({ ...(await original<typeof import("../../utils/export")>()), downloadFile: vi.fn() }));
vi.mock("../../components/editor/MarkdownEditor", () => ({
  MarkdownEditor: ({ menu, onClose }: { menu: React.ReactNode; onClose: () => void }) => (
    <div>
      <button type="button" onClick={onClose}>Back to notes</button>
      <input aria-label="Note title" data-view-heading="" />
      {menu && <span data-testid="page" />}
    </div>
  ),
}));
vi.mock("../../hooks/useNotes", async () => {
  const { useAppStore: store } = await import("../../store/appStore");
  return {
    NOTE_BODY_MAX_LENGTH: 100000,
    NOTE_TITLE_MAX_LENGTH: 255,
    useNotes: () => ({
      notes: store((state) => state.notes),
      loading: useNotesState.loading,
      createNote: vi.fn(),
      deleteNote,
      restoreNote: vi.fn(),
      archiveNote,
      unarchiveNote: vi.fn().mockResolvedValue(true),
    }),
  };
});

const note = (id: string, title: string, body: string, extra: Partial<Note> = {}): Note => ({
  id, user_id: "u1", title, markdown_body: body, tags: [],
  created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z", ...extra,
});
const attention = note("n1", "Attention", "# Attention\n\nSelf-attention **replaces** recurrence. It is cheap.", { tags: ["methods"] });
const gardens = note("n2", "Gardens", "Soil notes.");

const show = () => render(<TooltipProvider><NotesView /></TooltipProvider>);
const openButton = (title: string) => screen.getByRole("button", { name: `Open note: ${title}` });
const search = (value: string) => fireEvent.change(screen.getByRole("searchbox", { name: "Search notes" }), { target: { value } });

beforeEach(() => {
  vi.clearAllMocks();
  useNotesState.loading = false;
  window.history.replaceState(null, "", "/notes");
  useAppStore.setState({ notes: [attention, gardens], selectedNote: null });
});

describe("notes list", () => {
  it("shows each note's first sentence without its Markdown", () => {
    show();
    expect(screen.getByText("Self-attention replaces recurrence.")).toBeInTheDocument();
    expect(screen.queryByText(/\*\*/)).not.toBeInTheDocument();
  });

  it("opens a note at its own address and closes it at the list's", () => {
    show();
    fireEvent.click(openButton("Attention"));
    expect(window.location.pathname).toBe("/notes/n1");
    expect(screen.getByRole("region", { name: "Note" })).toBeInTheDocument();
    act(() => {
      window.history.replaceState(null, "", "/notes");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(screen.queryByRole("region", { name: "Note" })).not.toBeInTheDocument();
    expect(useAppStore.getState().selectedNote).toBeNull();
  });

  it("says when nothing matches and clears the search", async () => {
    show();
    search("zebra");
    expect(await screen.findByText("No notes match")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear search and filters" }));
    await waitFor(() => expect(openButton("Gardens")).toBeInTheDocument());
  });

  it("shows placeholders, not an empty list, while the first notes load", () => {
    useNotesState.loading = true;
    useAppStore.setState({ notes: [] });
    show();
    expect(screen.getByRole("status", { name: "Loading notes" })).toBeInTheDocument();
  });

  it("keeps archived notes out of the list until asked for", () => {
    useAppStore.setState({ notes: [attention, note("n3", "Old", "x", { archived_at: "2026-02-01T00:00:00Z" })] });
    show();
    expect(screen.queryByRole("button", { name: "Open note: Old" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Filter" }));
    fireEvent.click(screen.getByRole("radio", { name: "Archived (1)" }));
    expect(openButton("Old")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open note: Attention" })).not.toBeInTheDocument();
  });

  it("exports the picked notes, including one a search has since hidden", async () => {
    show();
    chooseFromMenu("More", "Select notes");
    fireEvent.click(screen.getByRole("checkbox", { name: "Select note: Attention" }));
    search("Soil");
    expect(await screen.findByText("1 selected, 1 not shown")).toBeInTheDocument();
    chooseFromMenu("Export selected", "Markdown");
    expect(vi.mocked(downloadFile).mock.calls[0]?.[0]).toContain("Self-attention");
    expect(vi.mocked(downloadFile).mock.calls[0]?.[0]).not.toContain("Soil notes");
  });
});

describe("deleting a note", () => {
  const deleteOpen = () => {
    show();
    fireEvent.click(openButton("Attention"));
    chooseFromMenu("More actions: Attention", "Delete note");
  };

  it("leaves the note open when the delete is refused", async () => {
    deleteNote.mockResolvedValue(false);
    deleteOpen();
    await waitFor(() => expect(deleteNote).toHaveBeenCalledWith("n1"));
    expect(window.location.pathname).toBe("/notes/n1");
    expect(useAppStore.getState().selectedNote?.id).toBe("n1");
  });

  it("closes it once deleted and offers to undo", async () => {
    deleteNote.mockResolvedValue(true);
    deleteOpen();
    await waitFor(() => expect(useAppStore.getState().selectedNote).toBeNull());
    expect(window.location.pathname).toBe("/notes");
    expect(vi.mocked(toast.success).mock.calls.some(([, options]) => Boolean(options?.action))).toBe(true);
  });
});
