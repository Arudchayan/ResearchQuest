import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import {
  demoSupabase,
  reloadDemoTablesFromStorage,
  resetDemoTablesToSeed,
} from "../../lib/demoSupabase";
import { clearListCache } from "../../lib/idbCache";
import {
  FEED_SOURCE_ALL,
  FEED_SOURCE_UNATTRIBUTED,
  useFeedItems,
} from "../../hooks/useFeedItems";
import { useFeedSources } from "../../hooks/useFeedSources";
import type { FeedItem, FeedSource } from "../../types/database";

// Full workflow on the demo adapter: the same query grammar and ON DELETE
// behaviour the production schema provides for feed_items.source_id.
vi.mock("../../lib/supabase", async () => {
  const { demoSupabase: client } = await import("../../lib/demoSupabase");
  return { isDemoMode: false, supabase: client };
});

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    loading: vi.fn(),
    warning: vi.fn(),
  },
}));

const USER_ID = "source-removal-user";
const LEAD_ID = "lead-kept-after-removal";

describe("removing a feed source keeps its lead triageable", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await clearListCache();
    resetDemoTablesToSeed();
  });

  it("removes the source, reloads, and triages the same lead under Unattributed", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);

    const sourcesHook = renderHook(() => useFeedSources(USER_ID));
    await waitFor(() => expect(sourcesHook.result.current.loading).toBe(false));
    let source: FeedSource | null = null;
    await act(async () => {
      source = await sourcesHook.result.current.addSource({
        name: "Alpha feed",
        kind: "rss",
        url: "https://alpha.example/feed.xml",
      });
    });
    expect(source).not.toBeNull();
    const sourceId = (source as FeedSource | null)?.id ?? "";

    const { error: insertError } = await demoSupabase.from("feed_items").insert({
      id: LEAD_ID,
      user_id: USER_ID,
      source_id: sourceId,
      type: "paper",
      title: "Linked lead",
      summary: null,
      url: null,
      payload: {},
      status: "new",
      external_id: null,
      published_at: "2026-09-20T12:00:00.000Z",
    });
    expect(insertError).toBeNull();

    const beforeRemoval = renderHook(() =>
      useFeedItems(USER_ID, { type: "all", status: "new", source: sourceId }),
    );
    await waitFor(() =>
      expect(beforeRemoval.result.current.items.map((item) => item.id)).toEqual([LEAD_ID]),
    );
    beforeRemoval.unmount();

    let removed = false;
    await act(async () => {
      removed = await sourcesHook.result.current.removeSource(sourceId);
    });
    expect(removed).toBe(true);
    expect(confirmSpy).toHaveBeenCalledWith(expect.stringContaining("Alpha feed"));
    sourcesHook.unmount();

    // Reload: hydrate every collection from what the demo saved.
    expect(reloadDemoTablesFromStorage()).toBe(true);

    const reloadedSources = renderHook(() => useFeedSources(USER_ID));
    await waitFor(() => expect(reloadedSources.result.current.loading).toBe(false));
    expect(reloadedSources.result.current.sources.map((item) => item.id)).not.toContain(sourceId);
    reloadedSources.unmount();

    const unattributed = renderHook(() =>
      useFeedItems(USER_ID, { type: "all", status: "new", source: FEED_SOURCE_UNATTRIBUTED }),
    );
    await waitFor(() =>
      expect(unattributed.result.current.items.map((item) => item.id)).toEqual([LEAD_ID]),
    );
    const lead = unattributed.result.current.items[0] as FeedItem;
    expect(lead.source_id).toBeNull();

    let triaged = false;
    await act(async () => {
      triaged = await unattributed.result.current.markFeedItemTriaged(LEAD_ID);
    });
    expect(triaged).toBe(true);
    expect(toast.success).toHaveBeenCalledWith(expect.anything());

    const { data: stored } = await demoSupabase
      .from("feed_items")
      .select("id,status,source_id")
      .eq("id", LEAD_ID);
    expect(stored).toEqual([{ id: LEAD_ID, status: "triaged", source_id: null }]);

    const everything = renderHook(() =>
      useFeedItems(USER_ID, { type: "all", status: "all", source: FEED_SOURCE_ALL }),
    );
    await waitFor(() => expect(everything.result.current.items).toHaveLength(1));
    expect(everything.result.current.items[0]?.status).toBe("triaged");
    confirmSpy.mockRestore();
  });
});
