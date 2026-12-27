import { describe, it, expect, beforeEach, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { usePapers } from "../../hooks/usePapers";
import { toast } from "sonner";
import { createDatabase, installDatabase } from "../mocks/database";
import { mockSupabaseClient, mockPaper } from "../mocks/supabase";
import { useAppStore } from "../../store/appStore";
import type { Paper } from "../../types/database";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), loading: vi.fn(), warning: vi.fn() },
}));

vi.mock("../../utils/gamification", () => ({
  awardXP: vi.fn().mockResolvedValue(true),
  notifyGamificationResult: vi.fn(),
  XP_REWARDS: { CREATE_PAPER: 10, UPDATE_PAPER_STATUS: 5 },
}));

type MockBuilder = Record<string, ReturnType<typeof vi.fn>>;

function buildPapersMock(singleResult: { data: unknown; error: unknown }) {
  const inserts: Record<string, unknown>[] = [];
  const updates: Record<string, unknown>[] = [];
  const builder: MockBuilder = {};
  builder.select = vi.fn().mockReturnValue(builder);
  builder.eq = vi.fn().mockReturnValue(builder);
  builder.neq = vi.fn().mockResolvedValue({ data: [], error: null });
  builder.in = vi.fn().mockResolvedValue({ data: [], error: null });
  builder.insert = vi.fn().mockImplementation((payload: Record<string, unknown>) => {
    inserts.push(payload);
    return builder;
  });
  builder.update = vi.fn().mockImplementation((payload: Record<string, unknown>) => {
    updates.push(payload);
    return builder;
  });
  builder.single = vi.fn().mockResolvedValue(singleResult);
  const profile: MockBuilder = {};
  profile.select = vi.fn().mockReturnValue(profile);
  profile.eq = vi.fn().mockReturnValue(profile);
  profile.single = vi.fn().mockResolvedValue({
    data: { auto_create_reading_tasks: false },
    error: null,
  });
  mockSupabaseClient.from.mockImplementation((table: string) =>
    table === "user_profiles" ? profile : builder,
  );
  return { inserts, updates, neq: builder.neq! };
}

describe("usePapers bibliographic metadata", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({ papers: [], papersLoading: false });
  });

  it("stores trimmed venue and publisher on create and drops blanks", async () => {
    const created = { ...mockPaper, id: "new" } as Paper;
    const { inserts } = buildPapersMock({ data: created, error: null });
    const { result } = renderHook(() => usePapers("test-user-id"));
    await act(async () => {
      await result.current.createPaper({
        title: "Proceedings paper",
        authors: ["A"],
        venue: "  Proc. Example Symposium ",
        publisher: "   ",
      });
    });
    expect(inserts).toHaveLength(1);
    expect(inserts[0]).toMatchObject({ venue: "Proc. Example Symposium" });
    expect(inserts[0]).not.toHaveProperty("publisher");
  });
});

describe("usePapers DOI edits", () => {
  const mine = { ...mockPaper, id: "mine", user_id: "test-user-id", doi: undefined } as Paper;
  const theirs = { ...mockPaper, id: "theirs", user_id: "test-user-id", doi: "10.5555/taken" } as Paper;

  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({ papers: [mine, theirs], papersLoading: false });
  });

  it("refuses a DOI already on another loaded paper without writing", async () => {
    const { updates } = buildPapersMock({ data: mine, error: null });
    const { result } = renderHook(() => usePapers("test-user-id"));
    let ok = true;
    await act(async () => {
      ok = await result.current.updatePaper("mine", { doi: "https://doi.org/10.5555/TAKEN" });
    });
    expect(ok).toBe(false);
    expect(updates).toHaveLength(0);
    expect(toast.error).toHaveBeenCalledWith("This paper (DOI) is already in your library");
    expect(useAppStore.getState().papers.find((p) => p.id === "mine")?.doi).toBeUndefined();
    expect(useAppStore.getState().papers.find((p) => p.id === "theirs")?.doi).toBe("10.5555/taken");
  });

  it("rejects a malformed DOI", async () => {
    const { updates } = buildPapersMock({ data: mine, error: null });
    const { result } = renderHook(() => usePapers("test-user-id"));
    let ok = true;
    await act(async () => {
      ok = await result.current.updatePaper("mine", { doi: "nope" });
    });
    expect(ok).toBe(false);
    expect(updates).toHaveLength(0);
  });

  it("stores the normalized DOI and rolls back when the server finds a clash", async () => {
    const database = createDatabase({ papers: [mine, { ...theirs, id: "elsewhere", doi: "10.9999/elsewhere" }] });
    installDatabase(database, "test-user-id");
    const { result } = renderHook(() => usePapers("test-user-id"));
    await act(async () => {
      await result.current.updatePaper("mine", { doi: "DOI: 10.1234/NEW." });
    });
    expect(database.row("papers", "mine")?.doi).toBe("10.1234/new");

    // The paper that owns this DOI is not in the loaded list.
    let ok = true;
    await act(async () => {
      ok = await result.current.updatePaper("mine", { doi: "10.9999/elsewhere" });
    });
    expect(ok).toBe(false);
    expect(database.sent("update")).toHaveLength(1);
    expect(toast.warning).toHaveBeenCalledWith("This paper (DOI) is already in your library");
    expect(useAppStore.getState().papers.find(({ id }) => id === "mine")?.doi).toBe("10.1234/new");
  });
});
