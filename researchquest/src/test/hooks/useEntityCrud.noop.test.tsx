import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useNotes } from "../../hooks/useNotes";
import { isUnchangedUpdate } from "../../hooks/useEntityCrud";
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

const note = (id: string, title: string, updated_at: string): Note => ({
  id,
  user_id: "user-1",
  title,
  markdown_body: "Body",
  tags: [],
  linked_entity_ids: [],
  created_at: "2026-12-01T00:00:00Z",
  updated_at,
} as Note);

// Regression for #1518: an edit that changes nothing still wrote, bumped updated_at and reordered.
describe("unchanged updates are a no-op", () => {
  let update: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({
      notes: [note("newer", "Newer", "2026-12-09T00:00:00Z"), note("older", "Older", "2026-12-01T00:00:00Z")],
      notesLoading: false,
    });
    update = vi.fn(() => {
      const chain: Record<string, unknown> = {};
      chain.eq = vi.fn(() => chain);
      chain.select = vi.fn(() => chain);
      chain.single = vi.fn().mockResolvedValue({ data: { id: "older" }, error: null });
      chain.maybeSingle = chain.single;
      chain.then = (resolve: (value: unknown) => unknown) =>
        Promise.resolve({ data: [{ id: "older" }], error: null }).then(resolve);
      return chain;
    });
    mockSupabaseClient.from.mockImplementation(() => ({ update }) as never);
  });

  it("does not write or reorder when the title is unchanged after trimming", async () => {
    const { result } = renderHook(() => useNotes("user-1"));
    let ok = false;
    await act(async () => {
      ok = await result.current.updateNote("older", { title: "  Older  " });
    });
    expect(ok).toBe(true);
    expect(update).not.toHaveBeenCalled();
    const notes = useAppStore.getState().notes;
    expect(notes.map((n) => n.id)).toEqual(["newer", "older"]);
    expect(notes[1]?.updated_at).toBe("2026-12-01T00:00:00Z");
  });

  it("still writes and reorders a genuine edit", async () => {
    const { result } = renderHook(() => useNotes("user-1"));
    await act(async () => {
      await result.current.updateNote("older", { title: "Older, revised" });
    });
    expect(update).toHaveBeenCalledWith({ title: "Older, revised" });
    expect(useAppStore.getState().notes.map((n) => n.id)).toEqual(["older", "newer"]);
  });
});

describe("isUnchangedUpdate", () => {
  const current = { title: "Paper", abstract: "", topic_ids: ["a", "b"], status: "To Read", source_url: null };

  it("treats empty patches, equal values, trimmed titles and unsent fields as unchanged", () => {
    expect(isUnchangedUpdate(current, {})).toBe(true);
    expect(isUnchangedUpdate(current, { title: " Paper ", topic_ids: ["a", "b"], status: "To Read" })).toBe(true);
    expect(isUnchangedUpdate(current, { source_url: undefined })).toBe(true);
  });

  it("detects any real change, including order, null-vs-value and non-title whitespace", () => {
    expect(isUnchangedUpdate(current, { status: "Reading" })).toBe(false);
    expect(isUnchangedUpdate(current, { topic_ids: ["b", "a"] })).toBe(false);
    expect(isUnchangedUpdate(current, { source_url: "https://example.org" })).toBe(false);
    expect(isUnchangedUpdate(current, { abstract: " " })).toBe(false);
    expect(isUnchangedUpdate(null, {})).toBe(false);
  });
});
