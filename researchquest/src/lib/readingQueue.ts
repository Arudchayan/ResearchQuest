/** Personal, device-local queue. Store only paper IDs, under the owning profile. */
export const READING_QUEUE_LIMIT = 200;
const MAX_ID_LENGTH = 128;
const QUEUE_EVENT = "researchquest-reading-queue-change";
type QueueStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
type QueueAction =
  | { type: "add"; id: string }
  | { type: "move"; id: string; direction: -1 | 1 }
  | { type: "remove"; ids: readonly string[] }
  | { type: "restore"; id: string; order: readonly string[]; index: number };

/** Ephemeral position of a confirmed deleted paper, not persisted. */
export interface ReadingQueuePosition {
  ownerId: string;
  id: string;
  order: readonly string[];
  index: number;
  lifetime: string;
}
// Keep only bounded, short-lived position context for overlapping Undo actions.
// Neither these positions nor their paper IDs are written to the lifetime key.
const pendingPositions = new WeakMap<QueueStorage, Map<string, { position: ReadingQueuePosition; at: number }[]>>();
const POSITION_CONTEXT_MS = 60_000;

// Explicit owner cleanup (accountDeletion/resetDemo); avoid broad legacy prefix purges of other profiles.
export const readingQueueKey = (ownerId: string) =>
  `rq-reading-queue-v1:${encodeURIComponent(ownerId)}`;

const lifetimeKey = (ownerId: string) => `rq-reading-queue-lifetime-v1:${encodeURIComponent(ownerId)}`;

function queueLifetime(ownerId: string, storage: QueueStorage, create = false): string | null | undefined {
  try {
    const key = lifetimeKey(ownerId);
    const existing = storage.getItem(key);
    if (existing !== null || !create) return existing;
    // A fresh token after every clear avoids the reset/repopulate ABA across tabs.
    const token = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join("");
    storage.setItem(key, token);
    return storage.getItem(key) === token ? token : undefined;
  } catch {
    return undefined;
  }
}

function positionContext(storage: QueueStorage, ownerId: string, lifetime: string) {
  let owners = pendingPositions.get(storage);
  if (!owners) pendingPositions.set(storage, owners = new Map());
  const now = Date.now();
  // Also prune inactive profiles instead of retaining their paper IDs indefinitely.
  for (const [owner, entries] of owners) {
    const active = entries.filter(entry => now - entry.at < POSITION_CONTEXT_MS);
    if (active.length) owners.set(owner, active);
    else owners.delete(owner);
  }
  const entries = (owners.get(ownerId) ?? []).filter(entry => entry.position.lifetime === lifetime);
  owners.set(ownerId, entries);
  return entries;
}

function browserStorage(): QueueStorage | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

function validId(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= MAX_ID_LENGTH;
}

/** undefined means unavailable storage; null means a genuinely empty queue. */
export function readingQueueRaw(ownerId: string, storage = browserStorage()): string | null | undefined {
  try {
    return storage?.getItem(readingQueueKey(ownerId));
  } catch {
    return undefined;
  }
}

export function parseReadingQueue(raw: string | null | undefined): string[] | null {
  if (raw === null) return [];
  if (raw === undefined || raw.length > READING_QUEUE_LIMIT * (6 * MAX_ID_LENGTH + 3) + 2) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length > READING_QUEUE_LIMIT || !parsed.every(validId)) return null;
    return [...new Set(parsed)];
  } catch {
    return null;
  }
}

export function editReadingQueue(ids: readonly string[], action: QueueAction): string[] {
  if (action.type === "remove") {
    const removed = new Set(action.ids);
    return ids.filter(id => !removed.has(id));
  }
  if (!validId(action.id)) return [...ids];
  if (action.type === "add") {
    return ids.includes(action.id) || ids.length >= READING_QUEUE_LIMIT ? [...ids] : [...ids, action.id];
  }
  if (action.type === "restore") {
    if (ids.includes(action.id) || ids.length >= READING_QUEUE_LIMIT) return [...ids];
    // Preserve every current entry and its current relative order. Prefer the
    // nearest surviving successor, then predecessor; otherwise use the rank.
    const after = action.order.slice(action.index + 1).find(id => ids.includes(id));
    const before = action.order.slice(0, action.index).reverse().find(id => ids.includes(id));
    const index = after !== undefined ? ids.indexOf(after)
      : before !== undefined ? ids.indexOf(before) + 1 : Math.min(action.index, ids.length);
    return [...ids.slice(0, index), action.id, ...ids.slice(index)];
  }
  const index = ids.indexOf(action.id), next = index + action.direction;
  if (index < 0 || next < 0 || next >= ids.length) return [...ids];
  const ordered = [...ids];
  [ordered[index], ordered[next]] = [ordered[next], ordered[index]];
  return ordered;
}

function notify(ownerId: string): void {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(QUEUE_EVENT, { detail: ownerId }));
}

export function subscribeReadingQueue(ownerId: string, listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onStorage = (event: StorageEvent) => {
    if (event.key === readingQueueKey(ownerId) || event.key === null) listener();
  };
  const onLocal = (event: Event) => {
    if ((event as CustomEvent<string>).detail === ownerId) listener();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(QUEUE_EVENT, onLocal);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(QUEUE_EVENT, onLocal);
  };
}

/** Re-read at the point of mutation rather than writing an old rendered list. */
export function changeReadingQueue(ownerId: string, action: QueueAction, storage = browserStorage()): boolean {
  if (!ownerId || !storage) return false;
  const current = parseReadingQueue(readingQueueRaw(ownerId, storage));
  if (current === null) return false; // do not overwrite unreadable data
  if ((action.type === "add" || action.type === "restore") && !current.includes(action.id) && (current.length >= READING_QUEUE_LIMIT || !validId(action.id))) return false;
  const next = editReadingQueue(current, action);
  if (next.length === current.length && next.every((id, index) => id === current[index])) {
    notify(ownerId); // another tab may already have applied this idempotent change
    return action.type !== "move";
  }
  try {
    const key = readingQueueKey(ownerId);
    const raw = JSON.stringify(next);
    storage.setItem(key, raw);
    if (storage.getItem(key) !== raw) return false;
    notify(ownerId);
    return true;
  } catch {
    return false;
  }
}

export function removeReadingQueueIds(ownerId: string, ids: readonly string[]): boolean {
  return changeReadingQueue(ownerId, { type: "remove", ids });
}

/** Capture the position at confirmed removal, not the earlier rendered order. */
export function removeReadingQueueForUndo(ownerId: string, id: string, storage = browserStorage()): ReadingQueuePosition | null {
  if (!ownerId || !storage) return null;
  const current = parseReadingQueue(readingQueueRaw(ownerId, storage));
  if (!current?.includes(id)) return null;
  const lifetime = queueLifetime(ownerId, storage, true);
  if (!changeReadingQueue(ownerId, { type: "remove", ids: [id] }, storage) || !lifetime) return null;
  const pending = positionContext(storage, ownerId, lifetime);
  // Reconstruct only missing, still-pending neighbors for the new receipt.
  // Current visible entries retain their actual order, including manual moves.
  let order = current;
  for (const { position } of [...pending].reverse()) {
    order = editReadingQueue(order, { type: "restore", id: position.id, order: position.order, index: position.index });
  }
  const position = { ownerId, id, order, index: order.indexOf(id), lifetime };
  const previous = pending.findIndex(entry => entry.position.id === id);
  if (previous >= 0) pending.splice(previous, 1);
  pending.push({ position, at: Date.now() });
  if (pending.length > READING_QUEUE_LIMIT) pending.shift();
  return position;
}

/** Reinsert only this paper; never overwrite later queue edits or a cleared queue. */
export function restoreReadingQueuePosition(position: ReadingQueuePosition, storage = browserStorage()): boolean {
  const { ownerId, id, order, index, lifetime } = position;
  if (!storage) return false;
  const currentLifetime = queueLifetime(ownerId, storage);
  if (currentLifetime === undefined) return false;
  if (lifetime !== currentLifetime) return true; // reset deliberately discarded it, even after repopulation
  if (readingQueueRaw(ownerId, storage) === null) return true;
  const pending = positionContext(storage, ownerId, lifetime);
  const restored = changeReadingQueue(ownerId, { type: "restore", id, order, index }, storage);
  if (restored) {
    const entry = pending.findIndex(item => item.position === position);
    if (entry >= 0) pending.splice(entry, 1);
  }
  return restored;
}

export function clearReadingQueue(ownerId: string, storage = browserStorage()): boolean {
  if (!ownerId || !storage) return false;
  try {
    // Invalidate position receipts before removing the queue itself. Never
    // claim a completed reset if the shared lifetime could not be discarded.
    const tokenKey = lifetimeKey(ownerId);
    if (storage.getItem(tokenKey) !== null) storage.removeItem(tokenKey);
    if (storage.getItem(tokenKey) !== null) return false;
    pendingPositions.get(storage)?.delete(ownerId);
    const key = readingQueueKey(ownerId);
    if (storage.getItem(key) !== null) storage.removeItem(key);
    if (storage.getItem(key) !== null) return false;
    notify(ownerId);
    return true;
  } catch {
    return false;
  }
}
