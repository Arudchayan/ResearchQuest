import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { useNotes } from "../../hooks/useNotes";
import { usePapers } from "../../hooks/usePapers";
import { useAppStore } from "../../store/appStore";
import { resetSaves } from "../../lib/rowSaves";
import { createDatabase, installDatabase, type Database } from "../mocks/database";
import type { Note, Paper } from "../../types/database";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), loading: vi.fn() },
}));

vi.mock("../../utils/gamification", () => ({
  awardXP: vi.fn().mockResolvedValue(true),
  notifyGamificationResult: vi.fn(),
  XP_REWARDS: { CREATE_NOTE: 5, UPDATE_NOTE: 2, CREATE_PAPER: 5, UPDATE_PAPER_STATUS: 5 },
}));

const note: Note = {
  id: "note-1", user_id: "user-1", title: "Draft", markdown_body: "Body", tags: [],
  created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z",
};

const paper = {
  id: "paper-1", user_id: "user-1", title: "Paper", authors: [], status: "To Read",
  doi: null, source_url: null, topic_ids: [], abstract: null, publication_date: null,
  created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z",
} as unknown as Paper;

// Regression for #1515: saving a record deleted from another connection reported success.
describe("updates that reach no stored row", () => {
  let database: Database;

  beforeEach(() => {
    vi.clearAllMocks();
    resetSaves();
    database = createDatabase({ notes: [note], papers: [paper] });
    installDatabase(database);
    useAppStore.setState({ notes: [note], papers: [paper], notesLoading: false, papersLoading: false });
  });

  it("reports a failed note save and shows the stored copy when the note was deleted elsewhere", async () => {
    database.remove("notes", "note-1");
    const { result } = renderHook(() => useNotes("user-1"));
    let ok = true;
    await act(async () => { ok = await result.current.updateNote("note-1", { title: "Edited elsewhere" }); });
    expect(ok).toBe(false);
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("no longer exists"));
    expect(useAppStore.getState().notes[0]?.title).toBe("Draft");
  });

  it("offers to keep the text of a note that was deleted elsewhere", async () => {
    database.remove("notes", "note-1");
    const { result } = renderHook(() => useNotes("user-1"));
    const keepText = vi.fn();
    await act(async () => { await result.current.updateNote("note-1", { markdown_body: "Mine" }, { keepText }); });
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringContaining("no longer exists"),
      expect.objectContaining({ duration: Infinity, action: { label: "Save as a new note", onClick: keepText } }),
    );
  });

  it("still reports success when the row was updated", async () => {
    const { result } = renderHook(() => useNotes("user-1"));
    let ok = false;
    await act(async () => { ok = await result.current.updateNote("note-1", { title: "Edited" }); });
    expect(database.sent("update")).toHaveLength(1);
    expect(ok).toBe(true);
    expect(useAppStore.getState().notes[0]?.title).toBe("Edited");
  });

  it("reports a failed paper save when the paper was deleted elsewhere", async () => {
    database.remove("papers", "paper-1");
    const { result } = renderHook(() => usePapers("user-1"));
    let ok = true;
    await act(async () => { ok = await result.current.updatePaper("paper-1", { status: "Reading" }); });
    expect(ok).toBe(false);
    expect(toast.success).not.toHaveBeenCalled();
    expect(useAppStore.getState().papers[0]?.status).toBe("To Read");
  });
});
