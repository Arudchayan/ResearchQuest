import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { useNotes } from "../../hooks/useNotes";
import { usePapers } from "../../hooks/usePapers";
import { useNoteCompose } from "../../components/notes/useNoteCompose";
import { useAppStore } from "../../store/appStore";
import { mockPaper, mockSupabaseClient } from "../mocks/supabase";
import type { Note, UserProfile } from "../../types/database";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), loading: vi.fn() },
}));
vi.mock("../../utils/gamification", () => ({
  awardXP: vi.fn().mockResolvedValue(null), notifyGamificationResult: vi.fn(),
  XP_REWARDS: { CREATE_NOTE: 5, UPDATE_NOTE: 2, CREATE_PAPER: 10 },
}));
vi.mock("../../lib/softNavigation", () => ({ navigateToView: vi.fn() }));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
const profile = (id: string): UserProfile => ({
  id, total_xp: 0, current_level: 1, current_streak: 0, longest_streak: 0,
  streak_freeze_tokens: 0, rest_days: 0, theme_preference: "light",
  created_at: "", updated_at: "", auto_create_reading_tasks: false,
});
const note = (owner: string, id: string): Note => ({
  id, user_id: owner, title: id, markdown_body: "Synthetic text", tags: [],
  created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z",
});
const paper = (owner: string, id: string) => ({ ...mockPaper, user_id: owner, id });
function switchOwner(id: string) {
  useAppStore.setState({ user: profile(id), notes: [note(id, "existing-" + id)], papers: [paper(id, "existing-" + id)] });
}
function leave(aba: boolean) {
  switchOwner("b");
  if (aba) switchOwner("a");
}

describe("shared create owner lifetime", () => {
  beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); switchOwner("a"); });
  afterEach(() => { useAppStore.setState({ user: null, notes: [], papers: [] }); });

  it.each(["B", "ABA rendered", "ABA batched"] as const)("retires retained note/single/batch callbacks across %s, but fresh callbacks work", async (transition) => {
    const inserts: { owner: string; table: string }[] = [];
    mockSupabaseClient.from.mockImplementation((table = "papers") => {
      if (table === "user_profiles") return { select: () => ({ eq: () => ({ single: () => Promise.resolve({ data: { auto_create_reading_tasks: false }, error: null }) }) }) } as never;
      return { insert: (input: { user_id: string; id?: string } | { user_id: string; id?: string }[]) => {
        const rows = Array.isArray(input) ? input : [input];
        const saved = rows.map((row, index) => {
          inserts.push({ owner: row.user_id, table });
          return table === "notes" ? note(row.user_id, row.id ?? "note-" + index) : paper(row.user_id, row.id ?? "paper-" + index);
        });
        return { select: () => Object.assign(Promise.resolve({ data: saved, error: null }), {
          single: () => Promise.resolve({ data: saved[0], error: null }),
        }) };
      } } as never;
    });
    const hook = renderHook(() => {
      const uid = useAppStore((state) => state.user?.id);
      return { notes: useNotes(uid), papers: usePapers(uid) };
    });
    const oldNote = hook.result.current.notes.createNote;
    const oldPaper = hook.result.current.papers.createPaper;
    const oldBatch = hook.result.current.papers.createPapers;
    if (transition === "ABA batched") act(() => leave(true));
    else {
      act(() => switchOwner("b"));
      if (transition === "ABA rendered") act(() => switchOwner("a"));
    }
    await act(async () => {
      expect(await oldNote({ markdown_body: "old A" })).toBeNull();
      expect(await oldPaper({ title: "old A", authors: [] })).toBeNull();
      expect(await oldBatch([{ title: "old A", authors: [] }])).toEqual([]);
    });
    expect(inserts).toEqual([]);
    const current = hook.result.current;
    await act(async () => {
      expect(await current.notes.createNote({ markdown_body: "fresh" })).not.toBeNull();
      expect(await current.papers.createPaper({ title: "fresh", authors: [] })).not.toBeNull();
      expect(await current.papers.createPapers([{ title: "fresh", authors: [] }])).toHaveLength(1);
    });
    const owner = transition === "B" ? "b" : "a";
    expect(inserts).toEqual([{ owner, table: "notes" }, { owner, table: "papers" }, { owner, table: "papers" }]);
  });

  it("retains same-owner callbacks through ordinary profile refresh", async () => {
    const insert = vi.fn(() => ({ select: () => ({ single: () => Promise.resolve({ data: note("a", "new"), error: null }) }) }));
    mockSupabaseClient.from.mockReturnValue({ insert } as never);
    const hook = renderHook(() => useNotes(useAppStore((state) => state.user?.id)));
    const old = hook.result.current.createNote;
    act(() => useAppStore.setState({ user: { ...profile("a"), total_xp: 10 } }));
    expect(hook.result.current.createNote).toBe(old);
    await act(async () => { expect(await old({ markdown_body: "fresh" })).not.toBeNull(); });
    expect(insert).toHaveBeenCalledTimes(1);
  });

  it("does not use the replacement owner's draft through a retained compose callback", async () => {
    const createNote = vi.fn(async () => note(useAppStore.getState().user!.id, "new"));
    const openNote = vi.fn();
    const hook = renderHook(() => useNoteCompose({
      userId: useAppStore((state) => state.user?.id), createNote, openNote,
      confirm: vi.fn(async () => true), setSelectedNote: vi.fn(), onDiscarded: vi.fn(), selectedNoteId: undefined,
    }));
    const old = hook.result.current.commitCompose;
    act(() => switchOwner("b"));
    await act(async () => { await hook.result.current.startBlank(); });
    act(() => hook.result.current.setCompose({ ...hook.result.current.compose!, body: "B draft" }));
    await act(async () => { await old(); });
    expect(createNote).not.toHaveBeenCalled();
    expect(hook.result.current.compose?.body).toBe("B draft");
    await act(async () => { await hook.result.current.commitCompose(); });
    expect(createNote).toHaveBeenCalledTimes(1);
    expect(openNote).toHaveBeenCalledWith(expect.objectContaining({ user_id: "b" }));
  });

  it("does not start old render callbacks on sign-out before React rerenders", async () => {
    const hook = renderHook(() => {
      const uid = useAppStore((state) => state.user?.id);
      return { notes: useNotes(uid), papers: usePapers(uid) };
    });
    const { notes, papers } = hook.result.current;
    const insert = vi.fn();
    mockSupabaseClient.from.mockReturnValue({ insert } as never);
    await act(async () => {
      useAppStore.setState({ user: null, papers: [], notes: [] });
      expect(await notes.createNote({ markdown_body: "old" })).toBeNull();
      expect(await papers.createPapers([{ title: "old", authors: [] }])).toEqual([]);
    });
    expect(insert).not.toHaveBeenCalled();
  });

  it.each([false, true])("drops late note settlement, owner ABA=%s", async (aba) => {
    const pending = deferred<{ data: Note; error: null }>();
    const insert = vi.fn(() => ({ select: () => ({ single: () => pending.promise }) }));
    mockSupabaseClient.from.mockReturnValue({ insert } as never);
    const hook = renderHook(() => useNotes(useAppStore((state) => state.user?.id)));
    let request!: Promise<Note | null>;
    act(() => { request = hook.result.current.createNote({ markdown_body: "private A" }); });
    expect(insert).toHaveBeenCalledTimes(1);
    act(() => leave(aba));
    const active = aba ? "a" : "b";
    const before = useAppStore.getState().notes;
    await act(async () => { pending.resolve({ data: note("a", "late-a"), error: null }); expect(await request).toBeNull(); });
    expect(useAppStore.getState().notes).toEqual(before);
    expect(useAppStore.getState().notes[0]?.user_id).toBe(active);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it.each([false, true])("drops late paper batch and receipts, owner ABA=%s", async (aba) => {
    const pending = deferred<{ data: ReturnType<typeof paper>[]; error: null }>();
    const insert = vi.fn(() => ({ select: () => pending.promise }));
    mockSupabaseClient.from.mockReturnValue({ insert } as never);
    const onRow = vi.fn();
    const hook = renderHook(() => usePapers(useAppStore((state) => state.user?.id)));
    let request!: ReturnType<typeof hook.result.current.createPapers>;
    act(() => { request = hook.result.current.createPapers([{ title: "A", authors: [] }], { ids: ["late-a"], onRow }); });
    expect(insert).toHaveBeenCalledTimes(1);
    act(() => leave(aba));
    const before = useAppStore.getState().papers;
    await act(async () => { pending.resolve({ data: [paper("a", "late-a")], error: null }); expect(await request).toEqual([]); });
    expect(useAppStore.getState().papers).toEqual(before);
    expect(toast.success).not.toHaveBeenCalled();
    expect(onRow).not.toHaveBeenCalled();
  });

  it.each(["single", "batch"] as const)("does not start %s insert after an old DOI preflight", async (kind) => {
    const pending = deferred<{ data: never[]; error: null }>();
    const insert = vi.fn(() => ({ select: () => Object.assign(Promise.resolve({ data: [], error: null }), {
      single: () => Promise.resolve({ data: paper("a", "late-a"), error: null }),
    }) }));
    mockSupabaseClient.from.mockReturnValue({ select: () => ({ eq: () => ({ in: () => pending.promise }) }), insert } as never);
    const hook = renderHook(() => usePapers(useAppStore((state) => state.user?.id)));
    const draft = { title: "A", authors: [], doi: "10.1234/ab" };
    let request!: Promise<unknown>;
    act(() => { request = kind === "single" ? hook.result.current.createPaper(draft) : hook.result.current.createPapers([draft]); });
    act(() => leave(true));
    await act(async () => { pending.resolve({ data: [], error: null }); await request; });
    expect(insert).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("does not retry a missing-column batch write for the retired owner", async () => {
    const pending = deferred<{ data: null; error: { code: string; message: string } }>();
    const insert = vi.fn(() => ({ select: () => pending.promise }));
    mockSupabaseClient.from.mockReturnValue({ insert } as never);
    const hook = renderHook(() => usePapers(useAppStore((state) => state.user?.id)));
    let request!: Promise<unknown>;
    act(() => { request = hook.result.current.createPapers([{ title: "A", authors: [], work_type: "journal-article" }]); });
    act(() => leave(true));
    await act(async () => { pending.resolve({ data: null, error: { code: "42703", message: "column work_type does not exist" } }); await request; });
    expect(insert).toHaveBeenCalledTimes(1);
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it("reconciles a committed stale note with its original id on a deliberate new-owner-lifetime retry", async () => {
    const pending = deferred<{ data: Note; error: null }>();
    let created!: Note;
    const insert = vi.fn((payload: { id: string }) => {
      created = { ...note("a", payload.id), title: "Same", markdown_body: "Same body" };
      return { select: () => ({ single: () => pending.promise }) };
    });
    const lookup = vi.fn(() => ({ eq: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: created, error: null }) }) }) }));
    mockSupabaseClient.from.mockReturnValue({ insert, select: lookup } as never);
    const hook = renderHook(() => useNotes(useAppStore((state) => state.user?.id)));
    const draft = { title: "Same", markdown_body: "Same body" };
    let request!: Promise<Note | null>;
    act(() => { request = hook.result.current.createNote(draft); });
    act(() => leave(true));
    await act(async () => {
      pending.resolve({ data: created, error: null });
      expect(await request).toBeNull();
      expect(useAppStore.getState().notes.some((row) => row.id === created.id)).toBe(false);
      expect(await hook.result.current.createNote(draft)).toEqual(created);
    });
    expect(insert).toHaveBeenCalledTimes(1);
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(useAppStore.getState().notes.some((row) => row.id === created.id)).toBe(true);
  });

  it("stops per-row recovery when the owner changes during the reconciliation read", async () => {
    const recovery = deferred<{ data: never[]; error: null }>();
    const insert = vi.fn(() => ({ select: () => Promise.resolve({ data: null, error: { code: "23514" } }) }));
    const lookup = vi.fn(() => ({ eq: () => ({ in: () => recovery.promise }) }));
    mockSupabaseClient.from.mockReturnValue({ insert, select: lookup } as never);
    const onRow = vi.fn();
    const hook = renderHook(() => usePapers(useAppStore((state) => state.user?.id)));
    let request!: Promise<unknown>;
    await act(async () => {
      request = hook.result.current.createPapers([{ title: "A", authors: [] }], { ids: ["a-paper"], onRow });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(lookup).toHaveBeenCalledTimes(1);
    act(() => leave(true));
    await act(async () => { recovery.resolve({ data: [], error: null }); expect(await request).toEqual([]); });
    expect(insert).toHaveBeenCalledTimes(1);
    expect(onRow).not.toHaveBeenCalled();
  });

  it.each([false, true])("does not clear or navigate a newer compose, owner ABA=%s", async (aba) => {
    const pending = deferred<Note | null>();
    const createNote = vi.fn(() => pending.promise);
    const openNote = vi.fn();
    const hook = renderHook(() => useNoteCompose({
      userId: useAppStore((state) => state.user?.id), createNote, openNote,
      confirm: vi.fn(async () => true), setSelectedNote: vi.fn(), onDiscarded: vi.fn(), selectedNoteId: undefined,
    }));
    await act(async () => { await hook.result.current.startBlank(); });
    act(() => hook.result.current.setCompose({ ...hook.result.current.compose!, body: "old A" }));
    let request!: Promise<void>;
    act(() => { request = hook.result.current.commitCompose(); });
    expect(createNote).toHaveBeenCalledTimes(1);
    act(() => leave(aba));
    await act(async () => { await hook.result.current.startBlank(); });
    act(() => hook.result.current.setCompose({ ...hook.result.current.compose!, body: "new draft" }));
    await act(async () => { pending.resolve(note("a", "late-note")); await request; });
    expect(hook.result.current.compose?.body).toBe("new draft");
    expect(openNote).not.toHaveBeenCalled();
    expect(hook.result.current.isCreating).toBe(false);
  });
});
