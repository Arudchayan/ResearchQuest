import { describe, it, expect, beforeEach, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { usePapers } from "../../hooks/usePapers";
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
  builder.neq = vi.fn().mockReturnValue(builder);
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
  return { inserts, updates };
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
