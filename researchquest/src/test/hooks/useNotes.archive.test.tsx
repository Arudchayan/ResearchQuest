import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { useNotes } from "../../hooks/useNotes";
import { awardXP } from "../../utils/gamification";
import { useAppStore } from "../../store/appStore";
import { mockSupabaseClient } from "../mocks/supabase";
import type { Note } from "../../types/database";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), loading: vi.fn() },
}));
vi.mock("../../utils/gamification", () => ({
  awardXP: vi.fn().mockResolvedValue(true),
  notifyGamificationResult: vi.fn(),
  XP_REWARDS: { CREATE_NOTE: 5, UPDATE_NOTE: 2 },
}));

const note: Note = {
  id: "note-1", user_id: "user-1", title: "Linked note", markdown_body: "Body #kept", tags: ["kept"],
  linked_entity_ids: ["paper-1"], created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z",
};

function updateChain(result: { data: unknown; error: unknown }) {
  const update = vi.fn(() => {
    const chain: Record<string, unknown> = {};
    chain.eq = vi.fn(() => chain);
    chain.select = vi.fn(() => chain);
    chain.then = (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve);
    return chain;
  });
  mockSupabaseClient.from.mockImplementation(() => ({ update }) as never);
  return update;
}

describe("archiving a note (#1135)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({ notes: [note], selectedNote: note, notesLoading: false });
  });

  it("sets only archived_at, keeps the ID and metadata, and awards no XP", async () => {
    const update = updateChain({ data: [{ id: "note-1" }], error: null });
    const { result } = renderHook(() => useNotes("user-1"));
    await act(async () => {
      expect(await result.current.archiveNote("note-1")).toBe(true);
    });
    expect(update).toHaveBeenCalledWith({ archived_at: expect.any(String) });
    const stored = useAppStore.getState().notes[0]!;
    expect(stored).toMatchObject({ id: "note-1", title: "Linked note", tags: ["kept"], linked_entity_ids: ["paper-1"], markdown_body: "Body #kept" });
    expect(stored.archived_at).toEqual(expect.any(String));
    expect(useAppStore.getState().selectedNote?.archived_at).toBe(stored.archived_at);
    expect(awardXP).not.toHaveBeenCalled();
  });

  it("restores the same note by clearing archived_at", async () => {
    const archived = { ...note, archived_at: "2026-12-02T00:00:00Z" };
    useAppStore.setState({ notes: [archived], selectedNote: archived });
    const update = updateChain({ data: [{ id: "note-1" }], error: null });
    const { result } = renderHook(() => useNotes("user-1"));
    await act(async () => {
      expect(await result.current.unarchiveNote("note-1")).toBe(true);
    });
    expect(update).toHaveBeenCalledWith({ archived_at: null });
    const stored = useAppStore.getState().notes[0]!;
    expect(stored.archived_at).toBeNull();
    expect(stored).toMatchObject({ id: "note-1", tags: ["kept"], linked_entity_ids: ["paper-1"] });
  });

  it("still awards XP for an ordinary edit", async () => {
    updateChain({ data: [{ id: "note-1" }], error: null });
    const { result } = renderHook(() => useNotes("user-1"));
    await act(async () => {
      await result.current.updateNote("note-1", { markdown_body: "Edited" });
    });
    expect(awardXP).toHaveBeenCalledTimes(1);
  });

  it("explains and keeps the note active when the database has no archive column yet", async () => {
    updateChain({ data: null, error: { code: "PGRST204", message: "Could not find the 'archived_at' column of 'notes' in the schema cache" } });
    const { result } = renderHook(() => useNotes("user-1"));
    await act(async () => {
      expect(await result.current.archiveNote("note-1")).toBe(false);
    });
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/database update.*not changed/), undefined);
    expect(useAppStore.getState().notes[0]?.archived_at).toBeUndefined();
    expect(useAppStore.getState().notes[0]?.title).toBe("Linked note");
  });
});
