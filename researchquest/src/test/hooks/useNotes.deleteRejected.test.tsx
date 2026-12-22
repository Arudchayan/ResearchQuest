import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { useNotes } from "../../hooks/useNotes";
import { useAppStore } from "../../store/appStore";
import { mockSupabaseClient } from "../mocks/supabase";
import type { Note } from "../../types/database";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), loading: vi.fn() },
}));

const note: Note = {
  id: "note-1", user_id: "user-1", title: "Open note", markdown_body: "Body", tags: [],
  created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z",
};

function deleteResult(error: unknown) {
  const chain: Record<string, unknown> = {};
  chain.eq = vi.fn(() => chain);
  chain.then = (resolve: (value: unknown) => unknown) => Promise.resolve({ error }).then(resolve);
  mockSupabaseClient.from.mockImplementation(() => ({ delete: vi.fn(() => chain) }) as never);
}

describe("deleting the open note (#1134)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({ notes: [note], selectedNote: note, notesLoading: false });
  });

  it("keeps the note open and says it was kept when the delete is rejected", async () => {
    deleteResult({ code: "42501", message: "permission denied" });
    const { result } = renderHook(() => useNotes("user-1"));
    let deleted = true;
    await act(async () => {
      deleted = await result.current.deleteNote("note-1");
    });
    expect(deleted).toBe(false);
    expect(useAppStore.getState().selectedNote?.id).toBe("note-1");
    expect(useAppStore.getState().notes.map((entry) => entry.id)).toEqual(["note-1"]);
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/permission denied.*The note was kept/), undefined);
  });

  it("keeps the note selected while the delete is pending and clears it once confirmed", async () => {
    deleteResult(null);
    const { result } = renderHook(() => useNotes("user-1"));
    let pending: Promise<boolean> | undefined;
    act(() => {
      pending = result.current.deleteNote("note-1");
      // Removed from the list at once, but still open until the server answers.
      expect(useAppStore.getState().selectedNote?.id).toBe("note-1");
    });
    await act(async () => {
      await pending;
    });
    expect(useAppStore.getState().selectedNote).toBeNull();
    expect(useAppStore.getState().notes).toEqual([]);
  });
});
