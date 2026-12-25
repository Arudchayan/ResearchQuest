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
  generation: number;
}
const queueGenerations = new Map<string, number>();
const generationOf = (ownerId: string) => queueGenerations.get(ownerId) ?? 0;

// Explicit owner cleanup (accountDeletion/resetDemo); avoid broad legacy prefix purges of other profiles.
export const readingQueueKey = (ownerId: string) =>
  `rq-reading-queue-v1:${encodeURIComponent(ownerId)}`;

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
  const generation = generationOf(ownerId);
  const order = parseReadingQueue(readingQueueRaw(ownerId, storage));
  const index = order?.indexOf(id) ?? -1;
  if (!order || index < 0 || !changeReadingQueue(ownerId, { type: "remove", ids: [id] }, storage)) return null;
  return { ownerId, id, order, index, generation };
}

/** Reinsert only this paper; never overwrite later queue edits or a cleared queue. */
export function restoreReadingQueuePosition(position: ReadingQueuePosition, storage = browserStorage()): boolean {
  const { ownerId, id, order, index, generation } = position;
  if (generation !== generationOf(ownerId)) return true; // account/demo reset deliberately discarded it
  if (readingQueueRaw(ownerId, storage) === null) return true; // key was cleared, not an empty saved queue
  return changeReadingQueue(ownerId, { type: "restore", id, order, index }, storage);
}

export function clearReadingQueue(ownerId: string, storage = browserStorage()): boolean {
  if (!ownerId || !storage) return false;
  try {
    const key = readingQueueKey(ownerId);
    if (storage.getItem(key) !== null) storage.removeItem(key);
    if (storage.getItem(key) !== null) return false;
    queueGenerations.set(ownerId, generationOf(ownerId) + 1);
    notify(ownerId);
    return true;
  } catch {
    return false;
  }
}
