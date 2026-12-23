import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { demoSupabase, resetDemoTablesToSeed } from "../../lib/demoSupabase";
import { clearListCache } from "../../lib/idbCache";
import { useFeedItems } from "../../hooks/useFeedItems";
import { feedItemMatchesFilters } from "../../lib/feedFilters";
import { feedIntakeLabel } from "../../lib/feedTriage";
import { todayKey } from "../../utils/time";
import type { FeedItem } from "../../types/database";

// The real hook against the demo adapter, so list, counts and writes share one grammar.
vi.mock("../../lib/supabase", async () => {
  const { demoSupabase: client } = await import("../../lib/demoSupabase");
  return { isDemoMode: false, supabase: client };
});
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const USER_ID = "triage-user";
const lead = (id: string, overrides: Partial<FeedItem> = {}): FeedItem => ({
  id,
  user_id: USER_ID,
  source_id: null,
  type: "paper",
  title: `Lead ${id}`,
  summary: null,
  url: null,
  payload: {},
  status: "new",
  external_id: null,
  published_at: null,
  created_at: "2026-09-21T12:00:00.000Z",
  updated_at: "2026-09-21T12:00:00.000Z",
  ...overrides,
});

const seed = async (rows: FeedItem[]) => {
  await demoSupabase.from("feed_items").insert(rows);
};
const stored = async (id: string) =>
  (await demoSupabase.from("feed_items").select("*").eq("id", id).single()).data as FeedItem;
const ids = (items: FeedItem[]) => items.map((item) => item.id).sort();

beforeEach(async () => {
  resetDemoTablesToSeed();
  localStorage.clear();
  await clearListCache();
});

describe("snoozed and pinned leads", () => {
  it("leave the inbox, its counts and bulk archive until the chosen day", async () => {
    await seed([
      lead("a"),
      lead("b", { snoozed_until: "2999-01-01" }),
      // Its day has come, so it is back.
      lead("c", { snoozed_until: todayKey() }),
    ]);
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    const { result } = renderHook(() => useFeedItems(USER_ID, { status: "new" }));
    await waitFor(() => expect(result.current.counts?.new).toBe(2));
    expect(ids(result.current.items)).toEqual(["a", "c"]);
    expect(result.current.triage).toBe(true);

    await act(async () => { await result.current.archiveMatchingFeedItems(); });

    expect((await stored("b")).status).toBe("new");
    expect((await stored("a")).status).toBe("archived");
    confirm.mockRestore();
  });

  it("names pinned and snoozed leads the archive would include", async () => {
    await seed([
      lead("a", { pinned_at: "2026-10-01T00:00:00.000Z", snoozed_until: "2999-01-01" }),
      lead("b", { pinned_at: "2026-10-01T00:00:00.000Z", status: "triaged" }),
      lead("c"),
    ]);
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const { result } = renderHook(() => useFeedItems(USER_ID, { view: "pinned", status: "all" }));
    await waitFor(() => expect(ids(result.current.items)).toEqual(["a", "b"]));

    await act(async () => { await result.current.archiveMatchingFeedItems(); });

    expect(confirm.mock.calls[0]?.[0]).toContain("This includes 2 pinned leads and 1 snoozed lead.");
    expect(confirm.mock.calls[0]?.[0]).toContain("pinned only");
    confirm.mockRestore();
  });

  it("agree between the server query and the realtime predicate", () => {
    const snoozed = lead("s", { snoozed_until: "2999-01-01" });
    expect(feedItemMatchesFilters(snoozed, { status: "new" })).toBe(false);
    expect(feedItemMatchesFilters(snoozed, { view: "snoozed" })).toBe(true);
    // A decided lead is never held back by an old snooze.
    expect(feedItemMatchesFilters({ ...snoozed, status: "archived" }, {})).toBe(true);
    expect(feedItemMatchesFilters(snoozed, { view: "pinned" })).toBe(false);
  });
});

describe("dismissal reasons and notes", () => {
  it("keeps the reason through a reload and drops it when the lead is restored", async () => {
    await seed([lead("a"), lead("b")]);
    const first = renderHook(() => useFeedItems(USER_ID, { status: "new" }));
    await waitFor(() => expect(first.result.current.items).toHaveLength(2));

    await act(async () => {
      await first.result.current.updateFeedLead("a", {
        status: "archived", dismiss_reason: "outside_scope", triage_note: "Not our field",
      });
    });
    first.unmount();

    const archived = renderHook(() => useFeedItems(USER_ID, { status: "archived" }));
    await waitFor(() => expect(archived.result.current.items).toHaveLength(1));
    expect(archived.result.current.items[0]).toMatchObject({
      dismiss_reason: "outside_scope", triage_note: "Not our field",
    });
    expect((await stored("b")).status).toBe("new");

    await act(async () => { await archived.result.current.restoreFeedItem("a"); });
    expect(await stored("a")).toMatchObject({ status: "new", dismiss_reason: null, triage_note: "Not our field" });
  });
});

describe("how a lead arrived", () => {
  it("is named only when the row records it", () => {
    expect(feedIntakeLabel({ payload: { submitted_via: "api" } })).toBe("Sent through the API");
    expect(feedIntakeLabel({ payload: { captured_manually: true } })).toBe("Added by hand");
    expect(feedIntakeLabel({ payload: {} })).toBeNull();
  });
});
