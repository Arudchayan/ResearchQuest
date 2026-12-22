import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { demoSupabase, resetDemoTablesToSeed } from "../../lib/demoSupabase";
import { clearListCache } from "../../lib/idbCache";
import { FEED_ITEMS_PAGE_SIZE, useFeedItems } from "../../hooks/useFeedItems";
import type { FeedItem } from "../../types/database";

// Runs the real hook against the demo Supabase adapter, which evaluates the
// same or()/order()/limit() grammar the keyset cursor uses.
vi.mock("../../lib/supabase", async () => {
  const { demoSupabase: client } = await import("../../lib/demoSupabase");
  return { isDemoMode: false, supabase: client };
});

const USER_ID = "keyset-user";
const TIED_PUBLISHED = "2026-09-20T12:00:00.000Z";
const TIED_CREATED = "2026-09-21T12:00:00.000Z";
const UNDATED_TIED_CREATED = "2026-01-02T00:00:00.000Z";

/**
 * 250 leads (three pages at the 100-row page size). Ties are deliberate:
 * 120 share both timestamps and straddle the first page boundary, 60 are
 * undated with an identical created_at, and the rest vary in created_at or
 * have a distinct publication date.
 */
function buildFixture(): FeedItem[] {
  const rows: FeedItem[] = [];
  const add = (published_at: string | null, created_at: string) => {
    const index = rows.length;
    rows.push({
      id: `lead-${String(index).padStart(3, "0")}`,
      user_id: USER_ID,
      source_id: null,
      type: "paper",
      title: `Lead ${index}`,
      summary: null,
      url: null,
      payload: {},
      status: "new",
      external_id: null,
      published_at,
      created_at,
      updated_at: created_at,
    });
  };
  for (let i = 0; i < 120; i += 1) add(TIED_PUBLISHED, TIED_CREATED);
  for (let i = 0; i < 60; i += 1) add(null, UNDATED_TIED_CREATED);
  for (let i = 0; i < 40; i += 1) {
    add(null, new Date(Date.UTC(2025, 0, 1) + i * 3_600_000).toISOString());
  }
  for (let i = 0; i < 30; i += 1) {
    add(new Date(Date.UTC(2026, 0, 1) + i * 86_400_000).toISOString(), TIED_CREATED);
  }
  return rows;
}

/** Independent oracle: publication date newest first with nulls last, then created_at, then id, all descending. */
function expectedOrder(rows: FeedItem[]) {
  const publishedKey = (row: FeedItem) => (row.published_at == null ? -Infinity : Date.parse(row.published_at));
  const descending = <T>(a: T, b: T) => (a === b ? 0 : a < b ? 1 : -1);
  return [...rows].sort((a, b) =>
    descending(publishedKey(a), publishedKey(b)) ||
    descending(Date.parse(a.created_at), Date.parse(b.created_at)) ||
    descending(a.id, b.id),
  ).map((row) => row.id);
}

describe("Feed keyset pagination against the demo adapter", () => {
  beforeEach(async () => {
    await clearListCache();
    resetDemoTablesToSeed();
  });

  it("returns every entitled lead exactly once across three pages of tied and undated rows", async () => {
    const fixture = buildFixture();
    expect(fixture).toHaveLength(250);
    const { error } = await demoSupabase.from("feed_items").insert(fixture);
    expect(error).toBeNull();

    const { result } = renderHook(() =>
      useFeedItems(USER_ID, { type: "all", status: "new" }),
    );
    await waitFor(() => expect(result.current.items).toHaveLength(FEED_ITEMS_PAGE_SIZE));
    expect(result.current.totalCount).toBe(250);
    expect(result.current.hasMore).toBe(true);

    await act(async () => { await result.current.loadOlderFeedItems(); });
    await waitFor(() => expect(result.current.items).toHaveLength(FEED_ITEMS_PAGE_SIZE * 2));
    expect(result.current.hasMore).toBe(true);

    await act(async () => { await result.current.loadOlderFeedItems(); });
    await waitFor(() => expect(result.current.items).toHaveLength(250));
    expect(result.current.hasMore).toBe(false);

    const ids = result.current.items.map((item) => item.id);
    expect(new Set(ids).size).toBe(250);
    expect(ids).toEqual(expectedOrder(fixture));
  });
});
