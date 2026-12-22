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

vi.mock("../../utils/gamification", () => ({
  awardXP: vi.fn().mockResolvedValue(true),
  notifyGamificationResult: vi.fn(),
  XP_REWARDS: { CREATE_NOTE: 5, UPDATE_NOTE: 2 },
}));

const note: Note = {
  id: "note-1", user_id: "user-1", title: "Draft", markdown_body: "Body", tags: [],
  created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z",
};

let outcome: () => Promise<unknown>;
const writes = vi.fn();

function chain() {
  const builder: Record<string, unknown> = {};
  for (const method of ["eq", "select", "single", "maybeSingle"]) builder[method] = () => builder;
  builder.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => {
    writes();
    return outcome().then(resolve, reject);
  };
  return builder;
}

const retryAction = () => vi.mocked(toast.error).mock.calls.at(-1)?.[1] as
  { action: { label: string; onClick: () => void } };

describe("mutations whose request rejects", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // A bare string, not an Error or a `{ error }` result.
    outcome = () => Promise.reject("socket hang up");
    mockSupabaseClient.from.mockImplementation(() => ({ update: chain, delete: chain, insert: chain }) as never);
    useAppStore.setState({ notes: [note], selectedNote: note, notesLoading: false });
  });

  it("rolls an update back and offers a retry that saves", async () => {
    const { result } = renderHook(() => useNotes("user-1"));
    let ok = true;
    await act(async () => { ok = await result.current.updateNote("note-1", { title: "Edited" }); });

    expect(ok).toBe(false);
    expect(useAppStore.getState().notes[0]?.title).toBe("Draft");
    expect(toast.error).toHaveBeenCalledWith("Failed to update note: socket hang up", expect.anything());
    expect(retryAction().action.label).toBe("Retry");

    outcome = () => Promise.resolve({ data: [{ id: "note-1", updated_at: "2026-12-02T00:00:00Z" }], error: null });
    await act(async () => { retryAction().action.onClick(); });
    expect(useAppStore.getState().notes[0]?.title).toBe("Edited");
  });

  it("does not let a late retry overwrite a newer edit", async () => {
    const { result } = renderHook(() => useNotes("user-1"));
    await act(async () => { await result.current.updateNote("note-1", { title: "Edited" }); });
    useAppStore.setState({ notes: [{ ...note, title: "Newer", updated_at: "2026-12-03T00:00:00Z" }] });
    await act(async () => { retryAction().action.onClick(); });

    expect(writes).toHaveBeenCalledTimes(1);
    expect(useAppStore.getState().notes[0]?.title).toBe("Newer");
  });

  it("puts a deleted row back and resolves instead of throwing", async () => {
    const { result } = renderHook(() => useNotes("user-1"));
    let ok = true;
    await act(async () => { ok = await result.current.deleteNote("note-1"); });
    expect(ok).toBe(false);
    expect(useAppStore.getState().notes.map(({ id }) => id)).toEqual(["note-1"]);
  });
});
