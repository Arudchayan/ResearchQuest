import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../../components/ui/tooltip";
import { NotesView } from "../../components/notes/NotesView";
import type { Note } from "../../types/database";
import { toast } from "sonner";

const { openNote, deleteNote, setSelectedNote, navigateToView } = vi.hoisted(() => ({
  openNote: {
    id: "open-note", user_id: "u1", title: "Kept note", markdown_body: "Still here",
    tags: [], created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z",
  } as Note,
  deleteNote: vi.fn(),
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
  useNotes: () => ({ notes: [openNote], createNote: vi.fn(), deleteNote, restoreNote: vi.fn(), loading: false }),
}));
vi.mock("../../lib/softNavigation", () => ({ navigateToView, subscribeSoftNavigation: () => () => {} }));
vi.mock("../../store/appStore", () => {
  const state = { notes: [openNote], selectedNote: openNote, setSelectedNote, user: { id: "u1" }, notesLoading: false };
  const useAppStore = () => state;
  // @ts-expect-error - mock injection
  useAppStore.getState = () => state;
  return { useAppStore };
});
vi.mock("../../components/editor/MarkdownEditor", () => ({
  MarkdownEditor: () => <div data-testid="markdown-editor">Editor</div>,
}));

async function confirmDelete() {
  fireEvent.click(screen.getByRole("button", { name: /Delete note/i }));
  fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
}

describe("NotesView deleting the open note (#1134)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState(null, "", "/notes/open-note");
  });

  it("leaves the note open and the route unchanged when the delete is rejected", async () => {
    deleteNote.mockResolvedValue(false);
    render(<TooltipProvider><NotesView /></TooltipProvider>);
    await confirmDelete();
    await waitFor(() => expect(deleteNote).toHaveBeenCalledWith("open-note"));
    expect(setSelectedNote).not.toHaveBeenCalledWith(null);
    expect(navigateToView).not.toHaveBeenCalled();
    expect(screen.getByTestId("markdown-editor")).toBeInTheDocument();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("closes the note and offers undo only after the delete is confirmed", async () => {
    deleteNote.mockResolvedValue(true);
    render(<TooltipProvider><NotesView /></TooltipProvider>);
    await confirmDelete();
    await waitFor(() => expect(navigateToView).toHaveBeenCalledWith("notes", "/notes"));
    expect(setSelectedNote).toHaveBeenCalledWith(null);
    expect(toast.success).toHaveBeenCalledWith("Note deleted", expect.objectContaining({ action: expect.objectContaining({ label: "Undo" }) }));
  });
});
