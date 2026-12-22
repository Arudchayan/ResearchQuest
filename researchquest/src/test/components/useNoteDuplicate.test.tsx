import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { useNoteDuplicate } from "../../components/notes/useNoteDuplicate";
import { useAppStore } from "../../store/appStore";
import type { Note } from "../../types/database";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const original: Note = {
  id: "orig", user_id: "u1", title: "Synthesis", markdown_body: "# Draft\n\nText #kept",
  tags: ["kept", "imported"], linked_entity_ids: ["paper-1"], archived_at: "2026-12-03T00:00:00Z",
  created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-02T00:00:00Z",
};

describe("useNoteDuplicate (#1136)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({ notes: [original] });
  });

  it("creates a new note from the text, tags and linked papers, titled as a copy and active", async () => {
    const created = { ...original, id: "copy" } as Note;
    const createNote = vi.fn().mockResolvedValue(created);
    const openNote = vi.fn();
    const { result } = renderHook(() => useNoteDuplicate({ createNote, openNote }));
    await act(async () => {
      await result.current.duplicateNote("orig");
    });
    expect(createNote).toHaveBeenCalledWith({
      title: "Synthesis (copy)",
      markdown_body: "# Draft\n\nText #kept",
      tags: ["kept", "imported"],
      linked_entity_ids: ["paper-1"],
    });
    expect(createNote.mock.calls[0]![0]).not.toHaveProperty("id");
    expect(createNote.mock.calls[0]![0]).not.toHaveProperty("archived_at");
    expect(openNote).toHaveBeenCalledWith(created);
    expect(result.current.copyNotice).toEqual({ copyId: "copy", originalId: "orig", originalTitle: "Synthesis" });
    expect(toast.success).toHaveBeenCalledWith(expect.stringContaining("Synthesis"), expect.objectContaining({ description: "The original note is unchanged." }));
    // The original row is untouched.
    expect(useAppStore.getState().notes[0]).toBe(original);
  });

  it("does nothing when the create fails", async () => {
    const createNote = vi.fn().mockResolvedValue(null);
    const openNote = vi.fn();
    const { result } = renderHook(() => useNoteDuplicate({ createNote, openNote }));
    await act(async () => {
      await result.current.duplicateNote("orig");
    });
    expect(openNote).not.toHaveBeenCalled();
    expect(result.current.copyNotice).toBeNull();
  });

  it("keeps the copy title within the title limit", async () => {
    const long = { ...original, title: "x".repeat(255) };
    useAppStore.setState({ notes: [long] });
    const createNote = vi.fn().mockResolvedValue({ ...long, id: "copy" });
    const { result } = renderHook(() => useNoteDuplicate({ createNote, openNote: vi.fn() }));
    await act(async () => {
      await result.current.duplicateNote("orig");
    });
    expect(createNote.mock.calls[0]![0].title).toHaveLength(255);
  });
});
