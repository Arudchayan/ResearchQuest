// @vitest-environment jsdom
import { IDBDatabase as FakeDatabase, IDBFactory, IDBObjectStore } from "fake-indexeddb";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  CACHE_OPEN_TIMEOUT_MS, CACHE_RETENTION, cacheKeyForList, clearAccountListCache, clearListCache, closeListCacheConnection, clearStaleKeys, getStaleKeysSnapshot,
  DELETION_STORAGE_PREFIX, forgetDeletedAccountCache, isDeletedAccount, isKnownDeletedAccount,
  LIST_CACHE_TTL_MS, LIST_CACHE_VERSION, markStaleKeys, readListCache,
  invalidateWorkspaceListCache, subscribeDeletedAccounts, subscribeStaleKeys, trimListCache, writeListCache,
} from "../../lib/idbCache";
import { setSignedOut } from "../../lib/signedOut";

const key = cacheKeyForList("notes", "demo-a");
const otherKey = cacheKeyForList("notes", "demo-b");
const deletionStorageKeys = () => Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index) ?? "")
  .filter((name) => name.startsWith(DELETION_STORAGE_PREFIX));

beforeEach(() => {
  closeListCacheConnection();
  vi.stubGlobal("indexedDB", new IDBFactory());
});

afterEach(async () => {
  await clearListCache();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function seedRaw(value: unknown, at = key) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open("rq-list-cache", 1);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("lists", "readwrite");
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.objectStore("lists").put(value, at);
  });
  db.close();
}

it("initializes the schema and preserves snapshots across module reloads", async () => {
  expect(await readListCache(key)).toBeNull();
  await writeListCache(key, [{ title: "Saved" }]);
  vi.resetModules();
  const cache = await import("../../lib/idbCache");
  expect(await cache.readListCache(key)).toMatchObject({ data: [{ title: "Saved" }], stale: false });
});

it("keeps concurrent writes for two users without mixing their records", async () => {
  await Promise.all([writeListCache(key, ["first"]), writeListCache(otherKey, ["second"])]);
  expect(await readListCache(key)).toMatchObject({ data: ["first"], stale: false });
  expect(await readListCache(otherKey)).toMatchObject({ data: ["second"], stale: false });
});

it("clears both the backend and stale keys", async () => {
  await writeListCache(key, ["value"]);
  markStaleKeys(key);
  await clearListCache();
  expect(await readListCache(key)).toBeNull();
  expect(getStaleKeysSnapshot()).toEqual([]);
});

it("retains stale data pending revalidation after the TTL boundary", async () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(1_000);
  await writeListCache(key, ["value"]);
  clock.mockReturnValue(1_000 + LIST_CACHE_TTL_MS);
  expect(await readListCache(key)).toMatchObject({ data: ["value"], stale: false });
  clock.mockReturnValue(1_001 + LIST_CACHE_TTL_MS);
  expect(await readListCache(key)).toMatchObject({ data: ["value"], stale: true });
});

it.each([
  { version: "obsolete", fetchedAt: 0, data: ["old"] },
  { version: LIST_CACHE_VERSION, fetchedAt: 0, data: "not an array" },
])("ignores an incompatible cache envelope (case %#)", async envelope => {
  await readListCache(key);
  await seedRaw(envelope);
  expect(await readListCache(key)).toBeNull();
});

it("uses in-memory storage when IndexedDB is unavailable", async () => {
  vi.stubGlobal("indexedDB", undefined);
  await writeListCache(key, ["fallback"]);
  expect(await readListCache(key)).toMatchObject({ data: ["fallback"], stale: false });
  await clearListCache();
  expect(await readListCache(key)).toBeNull();
});

it("retains the memory copy after quota failure during an outage", async () => {
  vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(() => {
    throw new DOMException("Fixture quota", "QuotaExceededError");
  });
  await expect(writeListCache(key, ["fallback"])).resolves.toBeUndefined();
  vi.spyOn(indexedDB, "open").mockImplementation(() => {
    throw new DOMException("Fixture unavailable", "SecurityError");
  });
  expect(await readListCache(key)).toMatchObject({ data: ["fallback"], stale: false });
});

it.each([false, true])("uses a failed write's memory snapshot while IndexedDB is readable (prior row: %s)", async hasPriorRow => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(1_000);
  if (hasPriorRow) await writeListCache(key, ["older disk"]);
  await writeListCache(otherKey, ["other owner"]);

  clock.mockReturnValue(2_000);
  vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(() => {
    throw new DOMException("Fixture quota", "QuotaExceededError");
  });
  await writeListCache(key, ["new memory"]);

  expect(await readListCache(key)).toMatchObject({ data: ["new memory"], stale: false });
  expect(await readListCache(otherKey)).toMatchObject({ data: ["other owner"], stale: false });
  clock.mockReturnValue(2_001 + LIST_CACHE_TTL_MS);
  expect(await readListCache(key)).toMatchObject({ data: ["new memory"], stale: true });
});

it("does not hide a newer disk row behind an unsaved snapshot or revive it after clear", async () => {
  vi.spyOn(Date, "now").mockReturnValue(1_000);
  vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(() => {
    throw new DOMException("Fixture quota", "QuotaExceededError");
  });
  await writeListCache(key, ["unsaved memory"]);
  await seedRaw({ version: LIST_CACHE_VERSION, fetchedAt: 1_001, data: ["newer disk"] });
  expect(await readListCache(key)).toMatchObject({ data: ["newer disk"], stale: false });

  vi.resetModules();
  const otherTab = await import("../../lib/idbCache");
  await otherTab.clearListCache();
  expect(await readListCache(key)).toBeNull();
});

it("prefers disk on a timestamp tie after a successful local write", async () => {
  vi.spyOn(Date, "now").mockReturnValue(1_000);
  await writeListCache(key, ["saved locally"]);
  await seedRaw({ version: LIST_CACHE_VERSION, fetchedAt: 1_000, data: ["saved on disk"] });
  expect(await readListCache(key)).toMatchObject({ data: ["saved on disk"], stale: false });
});

it("keeps the latest local snapshot on equal timestamps and ignores malformed disk rows", async () => {
  vi.spyOn(Date, "now").mockReturnValue(1_000);
  await writeListCache(key, ["old"]);
  vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(() => {
    throw new DOMException("Fixture quota", "QuotaExceededError");
  });
  await writeListCache(key, ["new"]);
  expect(await readListCache(key)).toMatchObject({ data: ["new"], stale: false });

  await seedRaw({ version: LIST_CACHE_VERSION, fetchedAt: 2_000, data: "invalid" });
  expect(await readListCache(key)).toMatchObject({ data: ["new"], stale: false });
  await seedRaw({ version: LIST_CACHE_VERSION, fetchedAt: "2000", data: ["invalid"] });
  expect(await readListCache(key)).toMatchObject({ data: ["new"], stale: false });
});

it("persists a successful retry and clears both stores afterward", async () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(1_000);
  await writeListCache(key, ["old"]);
  clock.mockReturnValue(2_000);
  vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(() => {
    throw new DOMException("Fixture quota", "QuotaExceededError");
  });
  await writeListCache(key, ["retry"]);
  expect(await readListCache(key)).toMatchObject({ data: ["retry"], stale: false });
  await writeListCache(key, ["retry"]);
  vi.resetModules();
  const coldCache = await import("../../lib/idbCache");
  expect(await coldCache.readListCache(key)).toMatchObject({ data: ["retry"], stale: false });

  await clearListCache();
  expect(await coldCache.readListCache(key)).toBeNull();
  vi.stubGlobal("indexedDB", undefined);
  expect(await readListCache(key)).toBeNull();
});

it("honors a committed clear from another module without reviving a saved copy", async () => {
  await writeListCache(key, ["previously committed"]);
  vi.resetModules();
  const otherTab = await import("../../lib/idbCache");
  expect(await otherTab.readListCache(key)).toMatchObject({ data: ["previously committed"], stale: false });

  await otherTab.clearListCache();
  expect(await readListCache(key)).toBeNull();
  vi.stubGlobal("indexedDB", undefined);
  expect(await readListCache(key)).toBeNull();
});

it("does not report an aborted first write as committed after request success", async () => {
  let aborted = false;
  const originalPut = IDBObjectStore.prototype.put;
  vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(function (
    this: IDBObjectStore, ...args: Parameters<IDBObjectStore["put"]>
  ) {
    const request = originalPut.apply(this, args);
    request.addEventListener("success", () => this.transaction.abort());
    this.transaction.addEventListener("abort", () => { aborted = true; });
    return request;
  });

  await writeListCache(key, ["first load"]);
  expect(aborted).toBe(true);
  expect(await readListCache(key)).toMatchObject({ data: ["first load"], stale: false });

  vi.resetModules();
  const otherTab = await import("../../lib/idbCache");
  expect(await otherTab.readListCache(key)).toBeNull();
  await writeListCache(key, ["durable retry"]);
  expect(await otherTab.readListCache(key)).toMatchObject({ data: ["durable retry"], stale: false });
  await otherTab.clearListCache();
  expect(await readListCache(key)).toBeNull();
});

it.each([false, true])("keeps an aborted write when a disk read was already in flight (prior row: %s)", async hasPriorRow => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(1_000);
  if (hasPriorRow) await writeListCache(key, ["old disk"]);

  const originalPut = IDBObjectStore.prototype.put;
  vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(function (
    this: IDBObjectStore, ...args: Parameters<IDBObjectStore["put"]>
  ) {
    const request = originalPut.apply(this, args);
    request.addEventListener("success", () => this.transaction.abort());
    return request;
  });
  const originalGet = IDBObjectStore.prototype.get;
  let pendingWrite: Promise<void> | undefined;
  vi.spyOn(IDBObjectStore.prototype, "get").mockImplementationOnce(function (
    this: IDBObjectStore, ...args: Parameters<IDBObjectStore["get"]>
  ) {
    const request = originalGet.apply(this, args);
    clock.mockReturnValue(2_000);
    pendingWrite = writeListCache(key, ["new memory"]);
    return request;
  });

  await readListCache(key);
  expect(pendingWrite).toBeDefined();
  await pendingWrite;
  expect(await readListCache(key)).toMatchObject({ data: ["new memory"], stale: false });

  vi.resetModules();
  const otherTab = await import("../../lib/idbCache");
  expect(await otherTab.readListCache(key)).toEqual(
    hasPriorRow ? { data: ["old disk"], stale: false, fetchedAt: 1_000 } : null,
  );
});

it("notifies only for changed stale keys and supports unsubscribe", () => {
  const listener = vi.fn();
  const unsubscribe = subscribeStaleKeys(listener);
  markStaleKeys(key);
  markStaleKeys(key);
  markStaleKeys(otherKey);
  clearStaleKeys("unknown");
  clearStaleKeys(key);
  expect(getStaleKeysSnapshot()).toEqual([otherKey]);
  expect(listener).toHaveBeenCalledTimes(3);
  unsubscribe();
  clearStaleKeys(otherKey);
  expect(listener).toHaveBeenCalledTimes(3);
});

it("falls back when the browser rejects opening an incompatible schema", async () => {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("rq-list-cache", 2);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  db.close();
  await writeListCache(key, ["fallback"]);
  expect(await readListCache(key)).toMatchObject({ data: ["fallback"], stale: false });
});

it("recovers the memory copy when a read transaction aborts", async () => {
  await writeListCache(key, ["fallback"]);
  const original = IDBObjectStore.prototype.get;
  vi.spyOn(IDBObjectStore.prototype, "get").mockImplementationOnce(function (
    this: IDBObjectStore, ...args: Parameters<IDBObjectStore["get"]>
  ) {
    const request = original.apply(this, args);
    this.transaction.abort();
    return request;
  });
  expect(await readListCache(key)).toMatchObject({ data: ["fallback"], stale: false });
});

it("commits the later of two overlapping writes to the same list", async () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(1_000);
  const earlier = writeListCache(key, ["earlier"]);
  clock.mockReturnValue(2_000);
  const later = writeListCache(key, ["later"]);
  await Promise.all([earlier, later]);

  // A new module instance has no memory fallback and must read the winner from disk.
  vi.resetModules();
  const coldCache = await import("../../lib/idbCache");
  expect(await coldCache.readListCache(key)).toMatchObject({ data: ["later"], stale: false });
});

it("uses memory when access to the IndexedDB getter itself is denied", async () => {
  // Register the replacement with Vitest so it restores the original descriptor.
  vi.stubGlobal("indexedDB", undefined);
  Object.defineProperty(globalThis, "indexedDB", {
    configurable: true,
    get() { throw new DOMException("Fixture storage denied", "SecurityError"); },
  });
  await writeListCache(key, ["available for this tab"]);
  expect(await readListCache(key)).toMatchObject({ data: ["available for this tab"], stale: false });
  expect(await readListCache(otherKey)).toBeNull();
  await clearListCache();
  expect(await readListCache(key)).toBeNull();
});

it("keeps a forgotten account purged in a fresh cache instance without affecting another owner", async () => {
  const owner = "deleted-fixture";
  const deletedKey = cacheKeyForList("notes", owner);
  const listener = vi.fn();
  const unsubscribe = subscribeDeletedAccounts(listener);
  await writeListCache(deletedKey, ["deleted"]);
  await writeListCache(otherKey, ["kept"]);

  try {
    await forgetDeletedAccountCache(owner);
    expect(isKnownDeletedAccount(owner)).toBe(true);
    expect(await readListCache(deletedKey)).toBeNull();
    expect(listener).toHaveBeenCalledExactlyOnceWith(owner);

    vi.resetModules();
    const fresh = await import("../../lib/idbCache");
    expect(await fresh.isDeletedAccount(owner)).toBe(true);
    expect(await fresh.isDeletedAccount("demo-b")).toBe(false);

    // Remove only the localStorage signal to exercise IndexedDB on its own.
    const markers = deletionStorageKeys();
    expect(markers).toHaveLength(1);
    expect(markers[0]).not.toContain(owner);
    markers.forEach((name) => localStorage.removeItem(name));
    vi.resetModules();
    const diskOnly = await import("../../lib/idbCache");
    // Check the write's transaction-level marker without priming its in-memory set.
    await diskOnly.writeListCache(deletedKey, ["late fixture"]);
    expect(await diskOnly.readListCache(deletedKey)).toBeNull();
    expect(await diskOnly.readListCache(otherKey)).toMatchObject({ data: ["kept"], stale: false });

    vi.resetModules();
    const reopened = await import("../../lib/idbCache");
    expect(await reopened.isDeletedAccount(owner)).toBe(true);
  } finally {
    unsubscribe();
    deletionStorageKeys().forEach((name) => localStorage.removeItem(name));
  }
});

it("invalidates only the cleared account's library snapshots", async () => {
  const feed = cacheKeyForList("feed_items", "demo-a:all:all");
  await writeListCache(key, [{ id: "cleared-title" }]);
  await writeListCache(cacheKeyForList("tasks", "demo-a"), [{ id: "task" }]);
  await writeListCache(otherKey, [{ id: "other-account" }]);
  await writeListCache(feed, [{ id: "feed" }]);
  markStaleKeys(key);

  await invalidateWorkspaceListCache("demo-a");

  expect(await readListCache(key)).toBeNull();
  expect(await readListCache(cacheKeyForList("tasks", "demo-a"))).toBeNull();
  expect(getStaleKeysSnapshot()).not.toContain(key);
  expect((await readListCache<{ id: string }>(otherKey))?.data).toEqual([{ id: "other-account" }]);
  expect((await readListCache<{ id: string }>(feed))?.data).toEqual([{ id: "feed" }]);
});

it("reads snapshots in readonly transactions and keeps writes and clears readwrite", async () => {
  await writeListCache(key, ["first"]);
  await writeListCache(otherKey, ["second"]);
  const transaction = vi.spyOn(FakeDatabase.prototype, "transaction");
  const modes = () => transaction.mock.calls.map(([, mode]) => mode);

  await Promise.all([readListCache(key), readListCache(otherKey), isDeletedAccount("demo-a")]);
  expect(modes()).toEqual(["readonly", "readonly", "readonly"]);

  transaction.mockClear();
  await writeListCache(key, ["updated"]);
  await invalidateWorkspaceListCache("demo-a");
  await clearListCache();
  expect(modes()).toEqual(["readwrite", "readwrite", "readwrite"]);
});

it("falls back to memory while another window holds the database, then recovers", async () => {
  // Deleting the database while an old connection stays open keeps every later
  // open pending without a blocked event, exactly like a stuck window.
  await writeListCache(key, ["on disk"]);
  const held = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("rq-list-cache", 1);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const deleted = new Promise<void>((resolve) => {
    indexedDB.deleteDatabase("rq-list-cache").onsuccess = () => resolve();
  });
  vi.resetModules();
  const stuck = await import("../../lib/idbCache");
  const started = performance.now();
  expect(await stuck.readListCache(key)).toBeNull();
  await stuck.writeListCache(key, ["this tab"]);
  expect((await stuck.readListCache(key))?.data).toEqual(["this tab"]);
  expect(await stuck.isDeletedAccount("demo-a")).toBe(false);
  // Only the first operation waits; the rest go straight to memory.
  expect(performance.now() - started).toBeLessThan(CACHE_OPEN_TIMEOUT_MS * 2);

  held.close();
  await deleted;
  vi.resetModules();
  const healthy = await import("../../lib/idbCache");
  await healthy.writeListCache(key, ["healthy tab"]);
  vi.resetModules();
  const reader = await import("../../lib/idbCache");
  expect((await reader.readListCache(key))?.data).toEqual(["healthy tab"]);
});

it("gives up at once when an upgrade reports that it is blocked", async () => {
  const open = vi.spyOn(indexedDB, "open").mockImplementation(() => {
    const request = {} as IDBOpenDBRequest;
    queueMicrotask(() => request.onblocked?.(new Event("blocked") as IDBVersionChangeEvent));
    return request;
  });
  await writeListCache(key, ["memory"]);
  expect((await readListCache(key))?.data).toEqual(["memory"]);
  expect(open).toHaveBeenCalledTimes(1);
});

it("serves a burst of reads and writes from one connection and lets an upgrade through", async () => {
  const open = vi.spyOn(indexedDB, "open");
  const keys = ["notes", "papers", "ideas"].map((resource) => cacheKeyForList(resource, "demo-a"));
  await Promise.all([
    ...keys.map((name) => readListCache(name)),
    ...keys.map((name) => writeListCache(name, [name])),
  ]);
  expect(open).toHaveBeenCalledTimes(1);

  // The idle connection must not block another tab's schema upgrade.
  const blocked = vi.fn();
  const upgraded = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("rq-list-cache", 2);
    request.onblocked = blocked;
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  upgraded.close();
  expect(blocked).not.toHaveBeenCalled();
  // Writes keep working from memory in the older tab.
  await writeListCache(keys[0]!, ["after upgrade"]);
  expect((await readListCache(keys[0]!))?.data).toEqual(["after upgrade"]);
});

it("reopens after the page is hidden or the connection dies", async () => {
  await writeListCache(key, ["kept"]);
  window.dispatchEvent(new Event("pagehide"));
  expect((await readListCache(key))?.data).toEqual(["kept"]);

  const transaction = FakeDatabase.prototype.transaction;
  vi.spyOn(FakeDatabase.prototype, "transaction").mockImplementationOnce(() => {
    throw new DOMException("The connection is closing", "InvalidStateError");
  }).mockImplementation(transaction);
  await writeListCache(key, ["written after reconnect"]);
  vi.resetModules();
  const reader = await import("../../lib/idbCache");
  expect((await reader.readListCache(key))?.data).toEqual(["written after reconnect"]);
});

it.each([
  ["missing", undefined],
  ["text", "2026-12-21"],
  ["not a number", Number.NaN],
  ["negative", -1],
])("rejects a stored list whose time is %s", async (_label, fetchedAt) => {
  await readListCache(key);
  await seedRaw({ version: LIST_CACHE_VERSION, fetchedAt, data: ["undated"] });
  expect(await readListCache(key)).toBeNull();
});

it("shows a list stamped in the future as stale and lets a real copy replace it", async () => {
  await readListCache(key);
  await seedRaw({ version: LIST_CACHE_VERSION, fetchedAt: Date.now() + 86_400_000, data: ["future"] });
  expect(await readListCache(key)).toEqual({ data: ["future"], stale: true, fetchedAt: 0 });
  await writeListCache(key, ["current"]);
  expect(await readListCache(key)).toMatchObject({ data: ["current"], stale: false });
});

it("still loads a sound snapshot written before the time checks", async () => {
  await readListCache(key);
  const fetchedAt = Date.now() - LIST_CACHE_TTL_MS - 1;
  await seedRaw({ version: LIST_CACHE_VERSION, fetchedAt, data: ["legacy"] });
  expect(await readListCache(key)).toEqual({ data: ["legacy"], stale: true, fetchedAt });
});

/** Keys as a new tab sees them, without this module's memory copies. */
async function storedKeys(keys: string[]) {
  vi.resetModules();
  const reader = await import("../../lib/idbCache");
  const found = await Promise.all(keys.map(async (name) => (await reader.readListCache(name)) && name));
  return found.filter(Boolean);
}

it("trims old and unreadable workspaces and keeps the active account", async () => {
  const day = 24 * 60 * 60 * 1000;
  const now = Date.now();
  const at = (owner: string) => cacheKeyForList("notes", owner);
  const row = (age: number) => ({ version: LIST_CACHE_VERSION, fetchedAt: now - age, data: ["row"] });
  await readListCache(key);
  await seedRaw(row(90 * day), at("active"));
  await seedRaw(row(1 * day), at("recent"));
  await seedRaw(row(2 * day), at("second"));
  await seedRaw(row(3 * day), at("over-limit"));
  const activeFeed = cacheKeyForList("feed_items", "active:all:new");
  const oldFeed = cacheKeyForList("feed_items", "over-limit:all:new");
  await seedRaw(row(80 * day), activeFeed);
  await seedRaw(row(4 * day), oldFeed);
  const obsolete = cacheKeyForList("papers", "recent");
  await seedRaw({ ...row(0), version: "obsolete" }, obsolete);
  await forgetDeletedAccountCache("gone-account");

  await trimListCache("active");

  expect(await storedKeys([at("active"), activeFeed, at("recent"), at("second"), at("over-limit"), oldFeed, obsolete]))
    .toEqual([at("active"), activeFeed, at("recent"), at("second")]);
  localStorage.clear();
  vi.resetModules();
  const fresh = await import("../../lib/idbCache");
  expect(await fresh.isDeletedAccount("gone-account")).toBe(true);
});

it("drops other workspaces once they pass the age limit, even under the count limit", async () => {
  await readListCache(key);
  await seedRaw({
    version: LIST_CACHE_VERSION, fetchedAt: Date.now() - CACHE_RETENTION.maxAgeMs - 60_000, data: ["row"],
  }, otherKey);
  await trimListCache("demo-a");
  expect(await storedKeys([otherKey])).toEqual([]);
});

it("trims the oldest rows first when the store is over its size limit", async () => {
  const now = Date.now();
  const half = "x".repeat(CACHE_RETENTION.maxChars / 2 - 100);
  const papers = cacheKeyForList("papers", "demo-a");
  const ideas = cacheKeyForList("ideas", "demo-a");
  await readListCache(key);
  const row = (age: number) => ({ version: LIST_CACHE_VERSION, fetchedAt: now - age, data: [half] });
  await seedRaw(row(0), otherKey);
  await seedRaw(row(1_000), key);
  await seedRaw(row(2_000), papers);
  await seedRaw(row(3_000), ideas);
  await trimListCache("demo-a");
  expect(await storedKeys([otherKey, key, papers, ideas])).toEqual([key, papers]);
});

it("forgets a deleted account's scoped feed snapshots", async () => {
  const feed = cacheKeyForList("feed_items", "feed-owner:paper:new");
  await writeListCache(feed, ["feed"]);
  await forgetDeletedAccountCache("feed-owner");
  expect(await readListCache(feed)).toBeNull();
  expect(await storedKeys([feed])).toEqual([]);
  localStorage.clear();
});

it("clears one account's snapshots and leaves other accounts alone", async () => {
  const feed = cacheKeyForList("feed_items", "demo-a:all:new");
  await writeListCache(key, ["mine"]);
  await writeListCache(feed, ["feed"]);
  await writeListCache(otherKey, ["theirs"]);
  markStaleKeys(key);
  await clearAccountListCache("demo-a");
  expect(getStaleKeysSnapshot()).not.toContain(key);
  expect(await storedKeys([key, feed, otherKey])).toEqual([otherKey]);
});

it("does not take back a list that was still loading when its account signed out", async () => {
  setSignedOut("demo-a", true);
  await writeListCache(key, ["late"]);
  await writeListCache(otherKey, ["other"]);
  setSignedOut("demo-a", false);
  expect(await readListCache(key)).toBeNull();
  expect(await readListCache(otherKey)).toMatchObject({ data: ["other"] });
  await writeListCache(key, ["back"]);
  expect(await readListCache(key)).toMatchObject({ data: ["back"] });
});
