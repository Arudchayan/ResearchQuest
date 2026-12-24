/** Personal, device-local queue. Store only paper IDs, under the owning profile. */
export const READING_QUEUE_LIMIT = 200;
const MAX_ID_LENGTH = 128;
const QUEUE_EVENT = "researchquest-reading-queue-change";
type QueueStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
type QueueAction =
  | { type: "add"; id: string }
  | { type: "move"; id: string; direction: -1 | 1 }
  | { type: "remove"; ids: readonly string[] };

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
  if (action.type === "add" && !current.includes(action.id) && (current.length >= READING_QUEUE_LIMIT || !validId(action.id))) return false;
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

export function clearReadingQueue(ownerId: string, storage = browserStorage()): boolean {
  if (!ownerId || !storage) return false;
  try {
    const key = readingQueueKey(ownerId);
    if (storage.getItem(key) !== null) storage.removeItem(key);
    if (storage.getItem(key) !== null) return false;
    notify(ownerId);
    return true;
  } catch {
    return false;
  }
}
