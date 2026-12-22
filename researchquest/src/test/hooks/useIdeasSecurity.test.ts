import { describe, it, expect, beforeEach, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useIdeas } from "../../hooks/useIdeas";
import { mockSupabaseClient } from "../mocks/supabase";
import { useAppStore } from "../../store/appStore";
import type { Idea } from "../../types/database";

// Mock toast
vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    loading: vi.fn(),
    warning: vi.fn(),
  },
}));

// Mock gamification utils
vi.mock("../../utils/gamification", () => ({
  awardXP: vi.fn().mockResolvedValue(true),
  notifyGamificationResult: vi.fn(),
  XP_REWARDS: {
    CREATE_IDEA: 10,
    ADVANCE_IDEA_STAGE: 20,
  },
}));

describe("useIdeas Security", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({ ideas: [], ideasLoading: false });
  });

  describe("Input Validation", () => {
    it("should reject idea title exceeding 255 characters", async () => {
      const { result } = renderHook(() => useIdeas("test-user-id"));
      const longTitle = "a".repeat(256);

      await act(async () => {
        const created = await result.current.createIdea({
          title: longTitle,
          description: "Valid description",
        });
        expect(created).toBeNull();
      });

      expect(mockSupabaseClient.rpc).not.toHaveBeenCalled();
    });

    it("should reject idea description exceeding 5000 characters", async () => {
      const { result } = renderHook(() => useIdeas("test-user-id"));
      const longDescription = "a".repeat(5001);

      await act(async () => {
        const created = await result.current.createIdea({
          title: "Valid Title",
          description: longDescription,
        });
        expect(created).toBeNull();
      });

      expect(mockSupabaseClient.rpc).not.toHaveBeenCalled();
    });

    it("should accept valid idea title and description", async () => {
      // Mock successful RPC call
      mockSupabaseClient.rpc.mockResolvedValueOnce({
        data: {
          id: "new-idea-id",
          user_id: "test-user-id",
          title: "Valid Title",
          description: "Valid Description",
          stage: "Seed",
          linked_note_ids: [],
          linked_paper_ids: [],
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        } as Idea,
        error: null,
      });

      const { result } = renderHook(() => useIdeas("test-user-id"));

      await act(async () => {
        const created = await result.current.createIdea({
          title: "Valid Title",
          description: "Valid Description",
        });
        expect(created).not.toBeNull();
      });

      expect(mockSupabaseClient.rpc).toHaveBeenCalled();
    });

    it("keeps the full explicit title and leaves the description empty", async () => {
      mockSupabaseClient.rpc.mockResolvedValueOnce({
        data: { id: "new-idea-id", user_id: "test-user-id", title: "x", stage: "Seed" } as Idea,
        error: null,
      });
      const { result } = renderHook(() => useIdeas("test-user-id"));

      await act(async () => {
        await result.current.createIdea({ title: "  Controls: limits: exceptions  " });
      });

      const args = mockSupabaseClient.rpc.mock.calls[0]?.[1] as Record<string, unknown>;
      expect(args.p_title).toBe("Controls: limits: exceptions");
      expect(args.p_description).toBeNull();
    });

    it("should reject update with title exceeding 255 characters", async () => {
      const existingIdea: Idea = {
        id: "idea-1",
        user_id: "test-user-id",
        title: "Original Title",
        description: "Original Desc",
        stage: "Seed",
        linked_note_ids: [],
        linked_paper_ids: [],
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      useAppStore.setState({ ideas: [existingIdea] });

      const { result } = renderHook(() => useIdeas("test-user-id"));
      const longTitle = "a".repeat(256);

      await act(async () => {
        const success = await result.current.updateIdea("idea-1", {
          title: longTitle,
        });
        expect(success).toBe(false);
      });

      expect(mockSupabaseClient.rpc).not.toHaveBeenCalled();
    });

    it("should reject update with description exceeding 5000 characters", async () => {
      const existingIdea: Idea = {
        id: "idea-1",
        user_id: "test-user-id",
        title: "Original Title",
        description: "Original Desc",
        stage: "Seed",
        linked_note_ids: [],
        linked_paper_ids: [],
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      useAppStore.setState({ ideas: [existingIdea] });

      const { result } = renderHook(() => useIdeas("test-user-id"));
      const longDescription = "a".repeat(5001);

      await act(async () => {
        const success = await result.current.updateIdea("idea-1", {
          description: longDescription,
        });
        expect(success).toBe(false);
      });

      expect(mockSupabaseClient.rpc).not.toHaveBeenCalled();
    });
  });
});

describe("useIdeas research details", () => {
  const stored: Idea = {
    id: "idea-1",
    user_id: "test-user-id",
    title: "Stored",
    stage: "Developing",
    linked_note_ids: ["n1"],
    linked_paper_ids: [],
    success_criteria: null,
    falsification_criteria: null,
    evidence_annotations: {},
    stage_history: [],
    next_review_date: null,
    archived_at: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  };

  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({ ideas: [stored] });
    mockSupabaseClient.rpc.mockResolvedValue({ data: stored, error: null });
  });

  it("sends the details, the stage reason and nothing transient to the RPC", async () => {
    const { result } = renderHook(() => useIdeas("test-user-id"));
    await act(async () => {
      await result.current.updateIdea(
        "idea-1",
        {
          stage: "Supported",
          stage_change_reason: " Replicated twice ",
          success_criteria: "AUC > 0.9",
          next_review_date: "2026-05-01",
        },
        "Developing",
      );
    });
    const args = mockSupabaseClient.rpc.mock.calls[0]![1];
    expect(args).toMatchObject({
      p_stage: "Supported",
      p_stage_reason: "Replicated twice",
      p_details: {
        success_criteria: "AUC > 0.9",
        next_review_date: "2026-05-01",
      },
    });
    expect(args.p_details).toEqual({ success_criteria: "AUC > 0.9", next_review_date: "2026-05-01" });
    expect(JSON.stringify(args)).not.toContain("stage_change_reason");
  });

  it("appends an optimistic stage event and never stores the reason on the row", async () => {
    mockSupabaseClient.rpc.mockImplementation(() => new Promise(() => {}));
    const { result } = renderHook(() => useIdeas("test-user-id"));
    await act(async () => {
      void result.current.updateIdea(
        "idea-1",
        { stage: "Supported", stage_change_reason: "Why" },
        "Developing",
      );
    });
    const row = useAppStore.getState().ideas[0]!;
    expect(row.stage_history).toEqual([
      expect.objectContaining({ from: "Developing", to: "Supported", reason: "Why" }),
    ]);
    expect(row).not.toHaveProperty("stage_change_reason");
  });

  it("patches only the title and adopts newer stage, links and history from the saved row", async () => {
    const saved: Idea = {
      ...stored,
      title: "Renamed",
      stage: "Supported",
      linked_note_ids: ["n1", "n2"],
      linked_paper_ids: ["p1"],
      next_review_date: "2026-05-01",
      stage_history: [{ from: "Developing", to: "Supported", at: "2026-01-02T00:00:00Z" }],
    };
    const builder = mockSupabaseClient.from.getMockImplementation()!();
    builder.single.mockResolvedValueOnce({ data: saved, error: null });
    mockSupabaseClient.from.mockReturnValueOnce(builder);

    const { result } = renderHook(() => useIdeas("test-user-id"));
    await act(async () => {
      expect(await result.current.updateIdea("idea-1", { title: "  Renamed  " }, "Developing")).toBe(true);
    });

    expect(builder.update).toHaveBeenCalledExactlyOnceWith({
      title: "Renamed",
      updated_at: expect.any(String),
    });
    expect(builder.eq.mock.calls).toEqual([["id", "idea-1"], ["user_id", "test-user-id"]]);
    expect(mockSupabaseClient.rpc).not.toHaveBeenCalled();
    expect(useAppStore.getState().ideas[0]).toEqual(saved);
  });

  it("saves ratings and pins as column-only updates that keep updated_at", async () => {
    const saved: Idea = { ...stored, pin_order: 2, priority_impact: 4 };
    const builder = mockSupabaseClient.from.getMockImplementation()!();
    builder.single.mockResolvedValueOnce({ data: saved, error: null });
    mockSupabaseClient.from.mockReturnValueOnce(builder);

    const { result } = renderHook(() => useIdeas("test-user-id"));
    await act(async () => {
      expect(await result.current.updateIdea("idea-1", { pin_order: 2, priority_impact: 4 }, "Developing")).toBe(true);
    });

    expect(builder.update).toHaveBeenCalledExactlyOnceWith({ priority_impact: 4, pin_order: 2 });
    expect(mockSupabaseClient.rpc).not.toHaveBeenCalled();
    expect(useAppStore.getState().ideas[0]?.updated_at).toBe(stored.updated_at);
  });

  it("rejects out-of-range ratings without writing", async () => {
    const { result } = renderHook(() => useIdeas("test-user-id"));
    await act(async () => {
      expect(await result.current.updateIdea("idea-1", { priority_effort: 9 }, "Developing")).toBe(false);
    });
    expect(mockSupabaseClient.rpc).not.toHaveBeenCalled();
  });

  it("reports a missing or deleted row as a failed rename", async () => {
    const { result } = renderHook(() => useIdeas("test-user-id"));
    await act(async () => {
      expect(await result.current.updateIdea("idea-1", { title: "Renamed" })).toBe(false);
    });
    expect(mockSupabaseClient.rpc).not.toHaveBeenCalled();
    expect(useAppStore.getState().ideas[0]?.title).toBe(stored.title);
  });

  it("sends an explicit null when clearing a loaded review date", async () => {
    useAppStore.setState({ ideas: [{ ...stored, next_review_date: "2026-05-01" }] });
    const { result } = renderHook(() => useIdeas("test-user-id"));
    await act(async () => {
      await result.current.updateIdea("idea-1", { next_review_date: null }, "Developing");
    });
    expect(mockSupabaseClient.rpc.mock.calls[0]![1].p_details).toEqual({
      next_review_date: null,
    });
  });

  it("omits the details for rows loaded before the columns existed", async () => {
    const legacy: Idea = { ...stored };
    for (const key of [
      "success_criteria",
      "falsification_criteria",
      "evidence_annotations",
      "stage_history",
      "next_review_date",
      "archived_at",
    ] as const) {
      delete legacy[key];
    }
    useAppStore.setState({ ideas: [legacy] });
    const { result } = renderHook(() => useIdeas("test-user-id"));
    await act(async () => {
      await result.current.updateIdea("idea-1", { description: "New context" }, "Developing");
    });
    const args = mockSupabaseClient.rpc.mock.calls[0]![1];
    expect(args).not.toHaveProperty("p_details");
    expect(args).not.toHaveProperty("p_stage_reason");
  });

  it("rejects overlong criteria and malformed review dates before calling the RPC", async () => {
    const { result } = renderHook(() => useIdeas("test-user-id"));
    await act(async () => {
      expect(
        await result.current.updateIdea("idea-1", { success_criteria: "a".repeat(2001) }),
      ).toBe(false);
      expect(
        await result.current.updateIdea("idea-1", { next_review_date: "next week" }),
      ).toBe(false);
    });
    expect(mockSupabaseClient.rpc).not.toHaveBeenCalled();
  });
});

describe("Idea mutations across tabs", () => {
  const stale: Idea = {
    id: "shared",
    user_id: "test-user-id",
    title: "Stale title",
    description: "Before",
    stage: "Seed",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  };
  const latest: Idea = {
    ...stale,
    title: "Newer title",
    description: "Before\n\nNewer paragraph",
    stage: "Developing",
    linked_note_ids: ["note-2"],
    linked_paper_ids: ["paper-2"],
    next_review_date: "2026-12-22",
    updated_at: "2026-01-01T00:00:01Z",
  };

  const response = (data: Idea | null) => {
    const query = {
      eq: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      update: vi.fn().mockReturnThis(),
      delete: vi.fn().mockReturnThis(),
      upsert: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data, error: null }),
    };
    mockSupabaseClient.from.mockReturnValueOnce(query);
    return query;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({
      user: { id: stale.user_id } as NonNullable<ReturnType<typeof useAppStore.getState>["user"]>,
      ideas: [stale],
      selectedIdea: stale,
    });
  });

  it("appends once after a competing write, without sending stale stage, title or links", async () => {
    response(stale);
    const firstWrite = response(null); // the stale revision matched no row
    response(latest);
    const saved = { ...latest, description: latest.description + "\n\nFindings" };
    const secondWrite = response(saved);

    const { result } = renderHook(() => useIdeas(stale.user_id));
    await act(async () => result.current.appendResearch(stale.id, "\n\nFindings"));
    expect(firstWrite.eq).toHaveBeenCalledWith("updated_at", stale.updated_at);
    expect(secondWrite.eq).toHaveBeenCalledWith("updated_at", latest.updated_at);
    expect(secondWrite.eq).toHaveBeenCalledWith("user_id", stale.user_id);
    expect(secondWrite.update).toHaveBeenCalledWith({ description: saved.description });
    expect(mockSupabaseClient.rpc).not.toHaveBeenCalled();
    expect(useAppStore.getState().selectedIdea).toEqual(saved);
  });

  it("does not append the same research twice when a landed write is retried", async () => {
    const landed = { ...latest, description: latest.description + "\n\nFindings" };
    response(landed);
    const write = response(landed);

    const { result } = renderHook(() => useIdeas(stale.user_id));
    await act(async () => result.current.appendResearch(stale.id, "\n\nFindings"));
    expect(write.update).toHaveBeenCalledWith({ description: landed.description });
  });

  it("does not truncate existing work or recreate a deleted idea", async () => {
    const { result } = renderHook(() => useIdeas(stale.user_id));
    const tooLong = response({ ...latest, description: "x".repeat(5_000) });
    await expect(result.current.appendResearch(stale.id, "\n\nNew work")).rejects.toThrow("exceed");
    expect(tooLong.update).not.toHaveBeenCalled();
    const missing = response(null);
    await expect(result.current.appendResearch(stale.id, "\n\nNew work")).rejects.toThrow("no longer exists");
    expect(missing.update).not.toHaveBeenCalled();
  });

  it("returns the owner-scoped deleted version and never overwrites a restored row", async () => {
    const deletion = response(latest);
    const restoreConflict = response(null);
    const { result } = renderHook(() => useIdeas(stale.user_id));
    await act(async () => {
      expect(await result.current.deleteIdea(stale.id)).toEqual(latest);
      expect(await result.current.restoreIdea(latest)).toBeNull();
    });
    expect(deletion.delete).toHaveBeenCalledOnce();
    expect(deletion.eq).toHaveBeenCalledWith("id", stale.id);
    expect(deletion.eq).toHaveBeenCalledWith("user_id", stale.user_id);
    expect(restoreConflict.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        title: latest.title,
        stage: latest.stage,
        linked_note_ids: latest.linked_note_ids,
        linked_paper_ids: latest.linked_paper_ids,
        next_review_date: latest.next_review_date,
      }),
      { onConflict: "id", ignoreDuplicates: true },
    );
    expect(useAppStore.getState().ideas).toEqual([]);
  });
});
