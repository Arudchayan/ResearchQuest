import { onAccountChange } from "./accountState";
import { hasSignedOut } from "./signedOut";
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

export const LIST_CACHE_VERSION = "rq-list-cache/v2";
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
  /** When the copy was fetched. 0 when the stored time can't be trusted. */
  fetchedAt: number;
}

// ---------------------------------------------------------------------------
// Storage backend: IndexedDB when available, in-memory otherwise (SSR,
// jsdom/vitest, private-mode failures all degrade gracefully).
// ---------------------------------------------------------------------------

const memoryStore = new Map<string, CacheEnvelope>();
const uncommitted = new WeakMap<CacheEnvelope, "pending" | "memory-only">();
const deletedAccounts = new Set<string>();
const deletionListeners = new Set<(userId: string) => void>();
const DELETION_MARKER_PREFIX = "deleted-account:";
export const DELETION_STORAGE_PREFIX = "rq-account-cache:";
const accountDigests = new Map<string, Promise<string>>();
let deletionChannel: BroadcastChannel | undefined;

/**
 * `list:<resource>:<userId>`, optionally followed by a scope such as a feed
 * filter, or `pin:<kind>:<userId>:<recordId>` (see `offlinePins.ts`).
 */
export function ownerForCacheKey(key: string): string | null {
  return /^(list|pin):/.test(key) ? key.split(":")[2] || null : null;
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

export function deletionMarker(userId: string): Promise<string> {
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

/** A held connection in another window can keep an open pending forever. */
export const CACHE_OPEN_TIMEOUT_MS = 2_000;
const OPEN_RETRY_MS = 30_000;
let skipOpensUntil = 0;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let abandoned = false;
    const giveUp = () => {
      abandoned = true;
      clearTimeout(timer);
      skipOpensUntil = performance.now() + OPEN_RETRY_MS;
      reject(new Error("IndexedDB open blocked"));
    };
    const request = indexedDB.open(DB_NAME, 1);
    const timer = setTimeout(giveUp, CACHE_OPEN_TIMEOUT_MS);
    request.onblocked = giveUp;
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) {
        request.result.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => {
      clearTimeout(timer);
      skipOpensUntil = 0;
      // Nobody is waiting for a late connection. Holding it could block other tabs.
      if (abandoned) request.result.close();
      else resolve(request.result);
    };
    request.onerror = () => {
      clearTimeout(timer);
      reject(request.error ?? new Error("IndexedDB open failed"));
    };
  });
}

/** The tab's only connection, shared by every operation until it is released. */
let connection: Promise<IDBDatabase> | undefined;

/** Close the shared connection once its running transactions finish. The next operation reopens it. */
export function closeListCacheConnection(): void {
  const closing = connection;
  connection = undefined;
  skipOpensUntil = 0;
  closing?.then((db) => db.close(), () => {});
}

/** Purges pass `retryNow`: they must try the disk even just after a blocked open. */
function connect(retryNow: boolean): Promise<IDBDatabase> {
  if (connection) return connection;
  // One stalled open is enough: later list reads go straight to memory for a while.
  if (!retryNow && performance.now() < skipOpensUntil) {
    return Promise.reject(new Error("IndexedDB is blocked"));
  }
  const opening = openDb();
  const release = () => { if (connection === opening) connection = undefined; };
  connection = opening;
  opening.then((db) => {
    // Another tab wants to upgrade or delete the database: let go at once.
    db.onversionchange = () => { release(); db.close(); };
    db.onclose = release;
  }, release);
  if (typeof window !== "undefined") window.addEventListener("pagehide", closeListCacheConnection);
  return opening;
}

export async function beginListCacheTransaction(mode: IDBTransactionMode, retryNow = false): Promise<IDBTransaction> {
  const db = await connect(retryNow);
  try {
    return db.transaction(STORE_NAME, mode);
  } catch {
    // The shared connection was closed under us, so use a new one.
    closeListCacheConnection();
    return (await connect(true)).transaction(STORE_NAME, mode);
  }
}

function idbRequest<T>(
  mode: IDBTransactionMode,
  make: (store: IDBObjectStore) => IDBRequest<T>,
  owner?: { userId: string; marker: string },
): Promise<T | undefined> {
  return beginListCacheTransaction(mode).then((tx) => new Promise<T | undefined>((resolve, reject) => {
    let result: T | undefined;
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
    const run = (store: IDBObjectStore) => {
      let request: IDBRequest<T>;
      try {
        request = make(store);
      } catch (error) {
        reject(error);
        return;
      }
      // Request success isn't durable until the entire transaction commits.
      request.onsuccess = () => { result = request.result; };
      request.onerror = () => { reject(request.error ?? new Error("IndexedDB request failed")); };
    };
    const store = tx.objectStore(STORE_NAME);
    if (!owner) {
      run(store);
      return;
    }
    const marker = store.get(owner.marker);
    marker.onsuccess = () => {
      if (marker.result || deletedAccounts.has(owner.userId)) rememberDeletedAccount(owner.userId);
      else run(store);
    };
  }));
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

function storageMarkerKey(marker: string): string {
  return DELETION_STORAGE_PREFIX + marker.slice(DELETION_MARKER_PREFIX.length);
}

/** Check the shared markers before publishing a network result to the UI. */
export async function isDeletedAccount(userId: string): Promise<boolean> {
  if (!deletedAccounts.has(userId)) {
    try {
      const marker = await deletionMarker(userId);
      try {
        if (typeof window !== "undefined" && window.localStorage.getItem(storageMarkerKey(marker)) === "1") {
          rememberDeletedAccount(userId);
          return true;
        }
      } catch {
        // Storage may be disabled; continue with IndexedDB.
      }
      if (idbAvailable()) {
        const removed = await idbRequest("readonly", (store) => store.get(marker));
        if (removed) rememberDeletedAccount(userId);
      }
    } catch {
      // In-memory deletion and broadcast remain available.
    }
  }
  return deletedAccounts.has(userId);
}

async function markerForKey(key: string) {
  const userId = ownerForCacheKey(key);
  return userId === null ? undefined : { userId, marker: await deletionMarker(userId) };
}

function isValidEnvelope(value: CacheEnvelope | null | undefined): value is CacheEnvelope {
  return value != null
    && value.version === LIST_CACHE_VERSION
    && Number.isFinite(value.fetchedAt)
    && value.fetchedAt >= 0
    && Array.isArray(value.data);
}

/** Tolerates small clock corrections between the write and the read. */
const CLOCK_SKEW_MS = 5 * 60 * 1000;

/**
 * Drop unusable rows. Rows from the future keep their data but lose their time,
 * so they read as stale and never outrank a newer copy.
 */
function usableEnvelope(value: CacheEnvelope | null | undefined): CacheEnvelope | undefined {
  if (!isValidEnvelope(value)) return undefined;
  return value.fetchedAt > Date.now() + CLOCK_SKEW_MS ? { ...value, fetchedAt: 0 } : value;
}

async function backendGet(key: string): Promise<CacheEnvelope | null> {
  getDeletionChannel();
  if (belongsToDeletedAccount(key)) return null;
  if (!idbAvailable()) return memoryStore.get(key) ?? null;
  const atReadStart = memoryStore.get(key);
  let disk: CacheEnvelope | undefined;
  try {
    const owner = await markerForKey(key);
    disk = usableEnvelope(await idbRequest<CacheEnvelope | undefined>("readonly", (store) => store.get(key), owner));
  } catch {
    return belongsToDeletedAccount(key) ? null : memoryStore.get(key) ?? null;
  }

  if (belongsToDeletedAccount(key)) return null;
  const local = memoryStore.get(key);
  const state = local && uncommitted.get(local);
  // A read that started before a write cannot retire that write's snapshot.
  const canUpdateMemory = local && local === atReadStart && state !== "pending";
  if (!disk) {
    // A successful read with no usable row is authoritative for committed entries.
    if (isValidEnvelope(local) && state) return local;
    if (canUpdateMemory) memoryStore.delete(key);
    return null;
  }
  if (isValidEnvelope(local) && state && local.fetchedAt >= disk.fetchedAt) return local;
  // A newer disk row supersedes an older, settled memory-only write.
  if (canUpdateMemory) memoryStore.set(key, disk);
  return disk;
}

async function backendSet(key: string, envelope: CacheEnvelope): Promise<void> {
  getDeletionChannel();
  const owner = ownerForCacheKey(key);
  // A list still loading, perhaps in another tab, when its account signed out.
  if (belongsToDeletedAccount(key) || (key.startsWith("list:") && owner && hasSignedOut(owner))) return;
  memoryStore.set(key, envelope);
  uncommitted.set(envelope, "pending");
  if (!idbAvailable()) {
    uncommitted.set(envelope, "memory-only");
    return;
  }
  try {
    await idbRequest("readwrite", (store) => store.put(envelope, key), await markerForKey(key));
    uncommitted.delete(envelope);
  } catch {
    uncommitted.set(envelope, "memory-only");
    // Memory copy above is the fallback; never throw for cache writes.
  }
}

async function deleteMatchingEntries(
  matches: (key: IDBValidKey) => boolean,
  marker?: string,
): Promise<void> {
  const tx = await beginListCacheTransaction("readwrite", true);
  await new Promise<void>((resolve, reject) => {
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
}

/** Other accounts' copies stay for a quick return, but not without limit. */
export const CACHE_RETENTION = {
  otherAccounts: 2,
  maxAgeMs: 30 * 24 * 60 * 60 * 1000,
  maxChars: 10_000_000,
};

/**
 * Trim snapshots nobody can reach: unreadable rows, other accounts past the
 * age or count limit, then the oldest rows over the size limit. The active
 * account is never aged out, and its newest row always stays.
 */
export async function trimListCache(activeUserId: string): Promise<void> {
  if (!idbAvailable()) return;
  try {
    const tx = await beginListCacheTransaction("readwrite");
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      const store = tx.objectStore(STORE_NAME);
      const rows: { key: string; owner: string; time: number; size: number }[] = [];
      const drop = (key: string) => {
        store.delete(key);
        memoryStore.delete(key);
      };
      const request = store.openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (cursor) {
          const key = String(cursor.primaryKey);
          const owner = ownerForCacheKey(key);
          const envelope = usableEnvelope(cursor.value as CacheEnvelope);
          if (key.startsWith("pin:")) {
            // Deliberately kept by its owner, so never retired here.
          } else if (owner && envelope) {
            rows.push({ key, owner, time: envelope.fetchedAt, size: JSON.stringify(envelope.data).length });
          } else if (!key.startsWith(DELETION_MARKER_PREFIX)) drop(key);
          cursor.continue();
          return;
        }
        // The active account first, then newest first.
        const rank = (owner: string) => Number(owner === activeUserId);
        rows.sort((a, b) => rank(b.owner) - rank(a.owner) || b.time - a.time);
        const others = new Set<string>();
        let size = 0;
        rows.forEach((row, index) => {
          if (row.owner !== activeUserId) {
            const full = !others.has(row.owner) && others.size >= CACHE_RETENTION.otherAccounts;
            if (full || Date.now() - row.time > CACHE_RETENTION.maxAgeMs) return drop(row.key);
            others.add(row.owner);
          }
          if (index > 0 && size + row.size > CACHE_RETENTION.maxChars) return drop(row.key);
          size += row.size;
        });
      };
    });
  } catch {
    // Trimming is housekeeping. The next sign-in tries again.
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
  if (belongsToDeletedAccount(key) || !isValidEnvelope(envelope)) return null;
  const age = Date.now() - envelope.fetchedAt;
  return {
    data: envelope.data as T[],
    stale: envelope.fetchedAt === 0 || age > ttlMs,
    fetchedAt: envelope.fetchedAt,
  };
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

/** Resources whose list snapshots hold research records removed by Clear data. */
export const CLEARABLE_LIST_RESOURCES = ["notes", "papers", "ideas", "tasks", "topics"] as const;

/**
 * Drop one account's list snapshots after its data was cleared, so an offline
 * reload cannot show cleared titles. Other accounts and unrelated lists
 * (feed items) keep their entries. Resolves once IndexedDB commits the purge.
 */
export async function invalidateWorkspaceListCache(userId: string): Promise<void> {
  const keys = new Set<string>(CLEARABLE_LIST_RESOURCES.map((resource) => cacheKeyForList(resource, userId)));
  for (const key of keys) {
    memoryStore.delete(key);
    clearStaleKeys(key);
  }
  if (!idbAvailable()) return;
  try {
    // Pinned records are copies of the cleared data too.
    await deleteMatchingEntries((key) => typeof key === "string" &&
      (keys.has(key) || (key.startsWith("pin:") && ownerForCacheKey(key) === userId)));
  } catch {
    // The in-memory copies are gone; a failed purge must not undo a clear.
  }
}

/**
 * Remove one account's list snapshots from this device. Cloud rows, pinned
 * records and preferences are untouched. Rejects if the disk copies remain.
 */
export async function clearAccountListCache(userId: string): Promise<void> {
  const owns = (key: IDBValidKey) =>
    typeof key === "string" && key.startsWith("list:") && ownerForCacheKey(key) === userId;
  for (const key of memoryStore.keys()) if (owns(key)) memoryStore.delete(key);
  staleSnapshot.filter(owns).forEach(clearStaleKeys);
  if (idbAvailable()) await deleteMatchingEntries(owns);
}

/**
 * Forget one deleted account. Resolve only after IndexedDB commits the purge.
 * The in-memory marker also rejects late writes from in-flight list requests.
 */
export async function forgetDeletedAccountCache(userId: string): Promise<void> {
  rememberDeletedAccount(userId);
  try { getDeletionChannel()?.postMessage(userId); } catch { /* Keep the other signals. */ }
  const marker = await deletionMarker(userId);
  try {
    if (typeof window !== "undefined") window.localStorage.setItem(storageMarkerKey(marker), "1");
  } catch {
    // If localStorage is disabled, the IndexedDB marker covers revalidation.
  }
  if (!idbAvailable()) return;
  // The marker and removal are atomic with respect to all tabs' cache writes.
  await deleteMatchingEntries(
    (key) => typeof key === "string" && ownerForCacheKey(key) === userId,
    marker,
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

onAccountChange(clearAllStaleKeys);
