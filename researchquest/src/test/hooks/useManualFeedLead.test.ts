import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { toast } from "sonner";
import "../mocks/supabase";
import { mockSupabaseClient } from "../mocks/supabase";
import {
  useManualFeedLead,
  validateManualLead,
  type ManualLeadDraft,
} from "../../hooks/useManualFeedLead";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const draft: ManualLeadDraft = {
  title: "  Read the new survey  ",
  type: "paper",
  url: " https://example.org/survey ",
  sourceId: "source-a",
};

function insertBuilder(result: { data: unknown; error: unknown }) {
  const builder = {
    insert: vi.fn(() => builder),
    select: vi.fn(() => builder),
    single: vi.fn(async () => result),
  };
  return builder;
}

describe("validateManualLead", () => {
  it("accepts a trimmed title, optional URL and a known source", () => {
    expect(validateManualLead(draft, ["source-a"])).toBeNull();
    expect(validateManualLead({ ...draft, url: "", sourceId: null }, [])).toBeNull();
  });

  it("rejects a blank title, a non-http URL and an unknown source", () => {
    expect(validateManualLead({ ...draft, title: "   " }, ["source-a"])).toMatch(/title/i);
    expect(validateManualLead({ ...draft, url: "javascript:alert(1)" }, ["source-a"])).toMatch(/url/i);
    expect(validateManualLead({ ...draft, url: "not a url" }, ["source-a"])).toMatch(/url/i);
    expect(validateManualLead(draft, [])).toMatch(/source/i);
  });
});

describe("useManualFeedLead", () => {
  beforeEach(() => {
    vi.mocked(toast.error).mockReset();
    vi.mocked(toast.success).mockReset();
    mockSupabaseClient.from.mockReset();
  });

  it("inserts a new lead owned by the user", async () => {
    const created = { id: "lead-1", title: "Read the new survey" };
    const builder = insertBuilder({ data: created, error: null });
    mockSupabaseClient.from.mockReturnValue(builder);
    const { result } = renderHook(() => useManualFeedLead("user-1"));

    let lead: unknown;
    await act(async () => {
      lead = await result.current.createLead(draft, ["source-a"]);
    });

    expect(lead).toEqual(created);
    expect(mockSupabaseClient.from).toHaveBeenCalledWith("feed_items");
    expect(builder.insert).toHaveBeenCalledWith({
      user_id: "user-1",
      source_id: "source-a",
      type: "paper",
      title: "Read the new survey",
      url: "https://example.org/survey",
      status: "new",
      payload: { captured_manually: true },
    });
  });

  it("does not write an invalid lead", async () => {
    const { result } = renderHook(() => useManualFeedLead("user-1"));
    let lead: unknown = "unset";
    await act(async () => {
      lead = await result.current.createLead({ ...draft, url: "ftp://x" }, ["source-a"]);
    });
    expect(lead).toBeNull();
    expect(mockSupabaseClient.from).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalled();
  });

  it("reports a failed insert without claiming success", async () => {
    mockSupabaseClient.from.mockReturnValue(
      insertBuilder({ data: null, error: { message: "boom" } }),
    );
    const { result } = renderHook(() => useManualFeedLead("user-1"));
    let lead: unknown = "unset";
    await act(async () => {
      lead = await result.current.createLead(draft, ["source-a"]);
    });
    expect(lead).toBeNull();
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith("Couldn't add the lead. Retry?");
  });
});
