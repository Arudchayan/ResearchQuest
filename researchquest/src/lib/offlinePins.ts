/**
 * Records a researcher chose to keep on this device. They share the list
 * cache's database but not its TTL or retention, and are scoped to one account.
 * Unlike list caching, failures are thrown: nothing may look saved when it isn't.
 */
import { beginListCacheTransaction, deletionMarker, ownerForCacheKey } from "./idbCache";

export const PIN_LIMIT = 20;
export type PinKind = "note" | "paper" | "idea";

export interface PinnableRecord {
  id: string;
  user_id: string;
  updated_at: string;
  title?: string;
  markdown_body?: string;
  authors?: string[];
  doi?: string | null;
  abstract?: string | null;
  description?: string;
  success_criteria?: string | null;
  falsification_criteria?: string | null;
  archived_at?: string | null;
}

export interface Pin {
  key: string;
  kind: PinKind;
  savedAt: number;
  record: PinnableRecord;
}

export class PinLimitError extends Error {}

const listeners = new Set<() => void>();

export function subscribePins(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function pinKey(kind: PinKind, userId: string, recordId: string): string {
  return `pin:${kind}:${userId}:${recordId}`;
}

const isOwnPin = (key: IDBValidKey, userId: string) =>
  typeof key === "string" && key.startsWith("pin:") && ownerForCacheKey(key) === userId;

/** Resolves once the transaction commits, so a resolved write is on disk. */
function committed(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error("Pin was not saved"));
  });
}

export async function savePin(userId: string, kind: PinKind, record: PinnableRecord): Promise<void> {
  if (record.user_id !== userId) throw new Error("Record belongs to another account");
  const marker = await deletionMarker(userId);
  const tx = await beginListCacheTransaction("readwrite", true);
  const done = committed(tx);
  const store = tx.objectStore("lists");
  const key = pinKey(kind, userId, record.id);
  let limited = false;
  const deleted = store.get(marker);
  deleted.onsuccess = () => {
    if (deleted.result) return tx.abort();
    const keys = store.getAllKeys();
    keys.onsuccess = () => {
      limited = keys.result.filter((other) => other !== key && isOwnPin(other, userId)).length >= PIN_LIMIT;
      if (limited) tx.abort();
      else store.put({ kind, savedAt: Date.now(), record }, key);
    };
  };
  await done.catch((error: unknown) => {
    throw limited ? new PinLimitError() : error;
  });
  listeners.forEach((listener) => listener());
}

export async function removePin(userId: string, key: string): Promise<void> {
  if (!isOwnPin(key, userId)) return;
  const tx = await beginListCacheTransaction("readwrite", true);
  const done = committed(tx);
  tx.objectStore("lists").delete(key);
  await done;
  listeners.forEach((listener) => listener());
}

/** Newest first. Rows that don't hold this account's record are ignored. */
export async function listPins(userId: string): Promise<Pin[]> {
  const tx = await beginListCacheTransaction("readonly");
  const done = committed(tx);
  const pins: Pin[] = [];
  const request = tx.objectStore("lists").openCursor();
  request.onsuccess = () => {
    const cursor = request.result;
    if (!cursor) return;
    const value = cursor.value as Partial<Pin> | undefined;
    if (isOwnPin(cursor.primaryKey, userId) && value?.record?.user_id === userId) {
      pins.push({ ...(value as Pin), key: cursor.primaryKey as string });
    }
    cursor.continue();
  };
  await done;
  return pins.sort((a, b) => b.savedAt - a.savedAt);
}
