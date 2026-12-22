import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { useNotes } from "../../hooks/useNotes";
import { usePapers } from "../../hooks/usePapers";
import { useAppStore } from "../../store/appStore";
import { mockSupabaseClient } from "../mocks/supabase";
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

/** An update chain whose terminal result is `result` for both await and .single(). */
function updateChain(result: { data: unknown; error: unknown }) {
  const update = vi.fn(() => {
    const chain: Record<string, unknown> = {};
    chain.eq = vi.fn(() => chain);
    chain.select = vi.fn(() => chain);
    chain.single = vi.fn().mockResolvedValue(result);
    chain.then = (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve);
    return chain;
  });
  mockSupabaseClient.from.mockImplementation(() => ({ update }) as never);
  return update;
}

// Regression for #1515: saving a record deleted from another connection reported success.
describe("updates that reach no stored row", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({ notes: [note], papers: [paper], notesLoading: false, papersLoading: false });
  });

  it("reports a failed note save and restores the snapshot when no row was affected", async () => {
    updateChain({ data: [], error: null });
    const { result } = renderHook(() => useNotes("user-1"));
    let ok = true;
    await act(async () => {
      ok = await result.current.updateNote("note-1", { title: "Edited elsewhere" });
    });
    expect(ok).toBe(false);
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("no longer exists"), undefined);
    expect(useAppStore.getState().notes[0]?.title).toBe("Draft");
  });

  it("still reports success when the row was updated", async () => {
    const update = updateChain({ data: [{ id: "note-1" }], error: null });
    const { result } = renderHook(() => useNotes("user-1"));
    let ok = false;
    await act(async () => {
      ok = await result.current.updateNote("note-1", { title: "Edited" });
    });
    expect(update).toHaveBeenCalledTimes(1);
    expect(ok).toBe(true);
    expect(useAppStore.getState().notes[0]?.title).toBe("Edited");
  });

  it("reports a failed paper save when a returning update comes back without a row", async () => {
    updateChain({ data: null, error: null });
    const { result } = renderHook(() => usePapers("user-1"));
    let ok = true;
    await act(async () => {
      ok = await result.current.updatePaper("paper-1", { status: "Reading" });
    });
    expect(ok).toBe(false);
    expect(toast.success).not.toHaveBeenCalled();
    expect(useAppStore.getState().papers[0]?.status).toBe("To Read");
  });
});
