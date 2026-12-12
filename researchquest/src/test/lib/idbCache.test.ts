import { IDBFactory, IDBObjectStore } from "fake-indexeddb";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  cacheKeyForList, clearListCache, clearStaleKeys, getStaleKeysSnapshot,
  LIST_CACHE_TTL_MS, LIST_CACHE_VERSION, markStaleKeys, readListCache,
  subscribeStaleKeys, writeListCache,
} from "../../lib/idbCache";

const key = cacheKeyForList("notes", "demo-a");
const otherKey = cacheKeyForList("notes", "demo-b");

beforeEach(() => {
  vi.stubGlobal("indexedDB", new IDBFactory());
});

afterEach(async () => {
  await clearListCache();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function seedRaw(value: unknown) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open("rq-list-cache", 1);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("lists", "readwrite");
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.objectStore("lists").put(value, key);
  });
  db.close();
}

it("initializes the schema and preserves snapshots across module reloads", async () => {
  expect(await readListCache(key)).toBeNull();
  await writeListCache(key, [{ title: "Saved" }]);
  vi.resetModules();
  const cache = await import("../../lib/idbCache");
  expect(await cache.readListCache(key)).toEqual({ data: [{ title: "Saved" }], stale: false });
});

it("keeps concurrent writes for two users without mixing their records", async () => {
  await Promise.all([writeListCache(key, ["first"]), writeListCache(otherKey, ["second"])]);
  expect(await readListCache(key)).toEqual({ data: ["first"], stale: false });
  expect(await readListCache(otherKey)).toEqual({ data: ["second"], stale: false });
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
  expect(await readListCache(key)).toEqual({ data: ["value"], stale: false });
  clock.mockReturnValue(1_001 + LIST_CACHE_TTL_MS);
  expect(await readListCache(key)).toEqual({ data: ["value"], stale: true });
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
  expect(await readListCache(key)).toEqual({ data: ["fallback"], stale: false });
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
  expect(await readListCache(key)).toEqual({ data: ["fallback"], stale: false });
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
  expect(await readListCache(key)).toEqual({ data: ["fallback"], stale: false });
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
  expect(await readListCache(key)).toEqual({ data: ["fallback"], stale: false });
});
