/**
 * Item 48 — IndexedDB read-through cache + stale-read banner.
 *
 * - Cache-hit renders instantly: a written entry reads back synchronously
 *   (no network) with `stale: false`.
 * - Stale banner shows/hides: `markStaleKeys` surfaces the banner,
 *   `clearStaleKeys` hides it.
 * - TTL expiry refetches: expired entries still return their rows (so the
 *   list paints immediately) flagged `stale: true`, signalling the caller
 *   to revalidate and banner.
 */
import { describe, expect, it, afterEach, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import {
  cacheKeyForList,
  clearAllStaleKeys,
  clearListCache,
  clearStaleKeys,
  getStaleKeysSnapshot,
  markStaleKeys,
  readListCache,
  writeListCache,
} from "../../lib/idbCache";
import { DEMO_USER_ID, DEMO_TABLES_STORAGE_KEY, LEGACY_DEMO_STORAGE_KEY } from "../../lib/demoData";
import { StaleBanner } from "../../components/layout/StaleBanner";

const KEY = cacheKeyForList("notes", "user-1");

afterEach(async () => {
  await clearListCache();
  clearAllStaleKeys();
  localStorage.removeItem(LEGACY_DEMO_STORAGE_KEY);
  localStorage.removeItem(DEMO_TABLES_STORAGE_KEY);
  vi.restoreAllMocks();
});

describe("idbCache list cache (item 48)", () => {
  it("returns a cache-hit instantly with stale:false", async () => {
    const rows = [{ id: "n1", title: "Cached note" }];
    await writeListCache(KEY, rows);

    const hit = await readListCache<{ id: string }>(KEY);
    expect(hit).not.toBeNull();
    expect(hit?.data).toEqual(rows);
    expect(hit?.stale).toBe(false);
  });

  it("returns null on a cache miss", async () => {
    await expect(readListCache(KEY)).resolves.toBeNull();
  });

  it("flags TTL-expired entries as stale while still returning rows", async () => {
    const rows = [{ id: "n1", title: "Old note" }];
    await writeListCache(KEY, rows);

    const expired = await readListCache<{ id: string }>(KEY, -1);
    expect(expired).not.toBeNull();
    expect(expired?.data).toEqual(rows);
    expect(expired?.stale).toBe(true);
  });

  it("drops entries after clearListCache", async () => {
    await writeListCache(KEY, [{ id: "n1" }]);
    await clearListCache();
    await expect(readListCache(KEY)).resolves.toBeNull();
  });

  it("does not import list data from a legacy demo cache", async () => {
    const oldKey = `list:notes:${DEMO_USER_ID}`;
    const currentKey = cacheKeyForList("notes", DEMO_USER_ID);
    await writeListCache(oldKey, [{ id: "old-demo-edit" }]);
    expect(currentKey).not.toBe(oldKey);
    await expect(readListCache(currentKey)).resolves.toBeNull();
  });

  it("leaves edited and reset demo data out of the secondary cache without touching signed-in caches", async () => {
    const demoKey = cacheKeyForList("notes", DEMO_USER_ID);
    const feedKey = cacheKeyForList("feed_items", `${DEMO_USER_ID}:all:new`);
    await writeListCache(demoKey, [{ id: "sample-demo-note" }]);
    expect((await readListCache(demoKey))?.data).toEqual([{ id: "sample-demo-note" }]);
    await writeListCache(KEY, [{ id: "signed-in-note" }]);

    localStorage.setItem(LEGACY_DEMO_STORAGE_KEY, '{"notes":[]}');
    await expect(readListCache(demoKey)).resolves.toBeNull();
    await writeListCache(feedKey, [{ id: "user-edited-lead" }]);
    localStorage.removeItem(LEGACY_DEMO_STORAGE_KEY);
    await expect(readListCache(feedKey)).resolves.toBeNull();

    localStorage.setItem(DEMO_TABLES_STORAGE_KEY, "null");
    await expect(readListCache(demoKey)).resolves.toBeNull();
    expect((await readListCache(KEY))?.data).toEqual([{ id: "signed-in-note" }]);
  });

  it("tracks stale keys for the banner signal", () => {
    expect(getStaleKeysSnapshot()).toEqual([]);
    markStaleKeys(KEY);
    expect(getStaleKeysSnapshot()).toEqual([KEY]);
    // Idempotent — no duplicate entries, no extra notifications.
    markStaleKeys(KEY);
    expect(getStaleKeysSnapshot()).toEqual([KEY]);
    clearStaleKeys(KEY);
    expect(getStaleKeysSnapshot()).toEqual([]);
  });
});

describe("StaleBanner (item 48)", () => {
  it("is hidden when no stale data is shown", () => {
    render(<StaleBanner />);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("shows while stale data renders and hides after revalidation", () => {
    render(<StaleBanner />);
    act(() => {
      markStaleKeys(KEY);
    });
    expect(screen.getByRole("status")).toHaveTextContent(/cached data/i);

    act(() => {
      clearStaleKeys(KEY);
    });
    expect(screen.queryByRole("status")).toBeNull();
  });
});
