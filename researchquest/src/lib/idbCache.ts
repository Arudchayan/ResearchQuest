/**
 * Read-through list cache (IndexedDB with in-memory fallback).
 *
 * Scope is deliberately narrow: list reads only. No write queue, no PWA
 * offline shell, no CRDT — lists render the cached snapshot immediately
 * while the caller revalidates, and a stale-read banner (see
 * `components/layout/StaleBanner.tsx`) appears only while stale data is
 * shown.
 *
 * - TTL: entries older than `LIST_CACHE_TTL_MS` are returned with
 *   `stale: true` so the UI can banner them, then overwritten on revalidate.
 * - Version key: `LIST_CACHE_VERSION` bumps invalidate old envelopes.
 * - Cache failures never throw to callers of the read/write helpers beyond
 *   a resolved null/no-op — a broken cache must not break list reads.
 */

export const LIST_CACHE_VERSION = "rq-list-cache/v1";
export const LIST_CACHE_TTL_MS = 5 * 60 * 1000;

export function cacheKeyForList(resource: string, userId: string): string {
  return `list:${resource}:${userId}`;
}

interface CacheEnvelope {
  version: string;
  fetchedAt: number;
  data: unknown[];
}

export interface CachedList<T> {
  data: T[];
  /** True when the entry is past TTL and shown pending revalidation. */
  stale: boolean;
}

// ---------------------------------------------------------------------------
// Storage backend: IndexedDB when available, in-memory otherwise (SSR,
// jsdom/vitest, private-mode failures all degrade gracefully).
// ---------------------------------------------------------------------------

const memoryStore = new Map<string, CacheEnvelope>();
const deletedAccounts = new Set<string>();
const deletionListeners = new Set<(userId: string) => void>();
const DELETION_MARKER_PREFIX = "deleted-account:";
const accountDigests = new Map<string, Promise<string>>();
let deletionChannel: BroadcastChannel | undefined;

function ownerForCacheKey(key: string): string | null {
  return key.startsWith("list:") ? key.slice(key.lastIndexOf(":") + 1) : null;
}

function belongsToDeletedAccount(key: string): boolean {
  const userId = ownerForCacheKey(key);
  return userId !== null && deletedAccounts.has(userId);
}

function rememberDeletedAccount(userId: string): void {
  if (deletedAccounts.has(userId)) return;
  deletedAccounts.add(userId);
  for (const key of memoryStore.keys()) {
    if (ownerForCacheKey(key) === userId) memoryStore.delete(key);
  }
  deletionListeners.forEach((listener) => listener(userId));
}

function getDeletionChannel(): BroadcastChannel | undefined {
  if (!deletionChannel && typeof window !== "undefined" && typeof window.BroadcastChannel === "function") {
    try {
      deletionChannel = new window.BroadcastChannel("rq-list-cache-account-deletion");
      deletionChannel.onmessage = ({ data }: MessageEvent<unknown>) => {
        if (typeof data === "string") rememberDeletedAccount(data);
      };
    } catch {
      // The persistent marker still covers tabs sharing IndexedDB.
    }
  }
  return deletionChannel;
}

function deletionMarker(userId: string): Promise<string> {
  const existing = accountDigests.get(userId);
  if (existing) return existing;
  // Keep only a digest, not the account ID or research data, in the durable marker.
  const digest = crypto.subtle.digest("SHA-256", new TextEncoder().encode(userId))
    .then((value) => DELETION_MARKER_PREFIX +
      Array.from(new Uint8Array(value), (byte) => byte.toString(16).padStart(2, "0")).join(""));
  accountDigests.set(userId, digest);
  return digest;
}

function idbAvailable(): boolean {
  try {
    return typeof indexedDB !== "undefined" && indexedDB !== null;
  } catch {
    return false;
  }
}

const DB_NAME = "rq-list-cache";
const STORE_NAME = "lists";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) {
        request.result.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("IndexedDB open failed"));
  });
}

function idbRequest<T>(
  make: (store: IDBObjectStore) => IDBRequest<T>,
  owner?: { userId: string; marker: string },
  mode: IDBTransactionMode = "readwrite",
): Promise<T | undefined> {
  return openDb().then(
    (db) =>
      new Promise<T | undefined>((resolve, reject) => {
        let settled = false;
        const tx = db.transaction(STORE_NAME, mode);
        tx.oncomplete = () => db.close();
        tx.onabort = () => {
          db.close();
          if (!settled) {
            settled = true;
            reject(tx.error ?? new Error("IndexedDB transaction aborted"));
          }
        };
        tx.onerror = () => {
          db.close();
          if (!settled) {
            settled = true;
            reject(tx.error ?? new Error("IndexedDB transaction failed"));
          }
        };
        const run = (store: IDBObjectStore) => {
          let request: IDBRequest<T>;
          try {
            request = make(store);
          } catch (error) {
            db.close();
            reject(error);
            return;
          }
          request.onsuccess = () => {
            settled = true;
            resolve(request.result);
          };
          request.onerror = () => {
            settled = true;
            reject(request.error ?? new Error("IndexedDB request failed"));
          };
        };
        const store = tx.objectStore(STORE_NAME);
        if (!owner) {
          run(store);
        } else {
          const marker = store.get(owner.marker);
          marker.onsuccess = () => {
            if (marker.result || deletedAccounts.has(owner.userId)) {
              rememberDeletedAccount(owner.userId);
              settled = true;
              resolve(undefined);
            } else {
              run(store);
            }
          };
        }
      }),
  );
}

/** Notify an active reader when its account is forgotten in this or another tab. */
export function subscribeDeletedAccounts(listener: (userId: string) => void): () => void {
  getDeletionChannel();
  deletionListeners.add(listener);
  return () => { deletionListeners.delete(listener); };
}

export function isKnownDeletedAccount(userId: string): boolean {
  return deletedAccounts.has(userId);
}

/** Check the shared marker before publishing a network result to the UI. */
export async function isDeletedAccount(userId: string): Promise<boolean> {
  if (!deletedAccounts.has(userId) && idbAvailable()) {
    try {
      const marker = await deletionMarker(userId);
      const removed = await idbRequest((store) => store.get(marker), undefined, "readonly");
      if (removed) rememberDeletedAccount(userId);
    } catch {
      // Without IndexedDB, the in-memory marker and broadcast are still available.
    }
  }
  return deletedAccounts.has(userId);
}

async function markerForKey(key: string) {
  const userId = ownerForCacheKey(key);
  return userId === null ? undefined : { userId, marker: await deletionMarker(userId) };
}

async function backendGet(key: string): Promise<CacheEnvelope | null> {
  getDeletionChannel();
  if (belongsToDeletedAccount(key)) return null;
  if (!idbAvailable()) return memoryStore.get(key) ?? null;
  try {
    const value = await idbRequest<CacheEnvelope | undefined>(
      (store) => store.get(key), await markerForKey(key),
    );
    return value ?? null;
  } catch {
    return belongsToDeletedAccount(key) ? null : memoryStore.get(key) ?? null;
  }
}

async function backendSet(key: string, envelope: CacheEnvelope): Promise<void> {
  getDeletionChannel();
  if (belongsToDeletedAccount(key)) return;
  if (!idbAvailable()) {
    memoryStore.set(key, envelope);
    return;
  }
  try {
    const result = await idbRequest((store) => store.put(envelope, key), await markerForKey(key));
    if (result !== undefined && !belongsToDeletedAccount(key)) memoryStore.set(key, envelope);
  } catch {
    if (!belongsToDeletedAccount(key)) memoryStore.set(key, envelope);
  }
}

async function deleteMatchingEntries(
  matches: (key: IDBValidKey) => boolean,
  marker?: string,
): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error("Account cache purge aborted"));
      const store = tx.objectStore(STORE_NAME);
      if (marker) store.put(true, marker);
      const request = store.openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        if (matches(cursor.primaryKey)) cursor.delete();
        cursor.continue();
      };
    });
  } finally {
    db.close();
  }
}

async function backendClear(): Promise<void> {
  memoryStore.clear();
  if (!idbAvailable()) return;
  try {
    await deleteMatchingEntries((key) => typeof key !== "string" || !key.startsWith(DELETION_MARKER_PREFIX));
  } catch {
    // Already cleared in memory; ignore.
  }
}

// ---------------------------------------------------------------------------
// Public read/write API.
// ---------------------------------------------------------------------------

export async function readListCache<T>(
  key: string,
  ttlMs: number = LIST_CACHE_TTL_MS,
): Promise<CachedList<T> | null> {
  let envelope: CacheEnvelope | null = null;
  try {
    envelope = await backendGet(key);
  } catch {
    return null;
  }
  if (belongsToDeletedAccount(key) || !envelope || envelope.version !== LIST_CACHE_VERSION) return null;
  if (!Array.isArray(envelope.data)) return null;
  const age = Date.now() - envelope.fetchedAt;
  return { data: envelope.data as T[], stale: age > ttlMs };
}

export async function writeListCache<T>(
  key: string,
  data: T[],
): Promise<void> {
  try {
    await backendSet(key, {
      version: LIST_CACHE_VERSION,
      fetchedAt: Date.now(),
      data: [...data],
    });
  } catch {
    // Cache writes are best-effort.
  }
}

export async function clearListCache(): Promise<void> {
  try {
    await backendClear();
  } catch {
    // Best-effort.
  }
  clearAllStaleKeys();
}

/**
 * Forget one deleted account. Resolve only after IndexedDB commits the purge.
 * The in-memory marker also rejects late writes from in-flight list requests.
 */
export async function forgetDeletedAccountCache(userId: string): Promise<void> {
  rememberDeletedAccount(userId);
  getDeletionChannel()?.postMessage(userId);
  if (!idbAvailable()) return;
  // The marker and removal are atomic with respect to all tabs' cache writes.
  await deleteMatchingEntries(
    (key) => typeof key === "string" && ownerForCacheKey(key) === userId,
    await deletionMarker(userId),
  );
}

// ---------------------------------------------------------------------------
// Stale-read signal for the banner. Module-level so any list hook can mark
// keys without prop drilling; the banner subscribes once at shell level.
// ---------------------------------------------------------------------------

let staleSnapshot: readonly string[] = [];
const staleListeners = new Set<() => void>();

function emitStaleChange(next: readonly string[]): void {
  staleSnapshot = next;
  staleListeners.forEach((listener) => listener());
}

export function subscribeStaleKeys(listener: () => void): () => void {
  staleListeners.add(listener);
  return () => {
    staleListeners.delete(listener);
  };
}

export function getStaleKeysSnapshot(): readonly string[] {
  return staleSnapshot;
}

export function markStaleKeys(key: string): void {
  if (staleSnapshot.includes(key)) return;
  emitStaleChange([...staleSnapshot, key]);
}

export function clearStaleKeys(key: string): void {
  if (!staleSnapshot.includes(key)) return;
  emitStaleChange(staleSnapshot.filter((entry) => entry !== key));
}

export function clearAllStaleKeys(): void {
  if (staleSnapshot.length === 0) return;
  emitStaleChange([]);
}
