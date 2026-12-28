/**
 * Edits the server could not be asked to store, in browser storage so that they
 * survive a reload. All tabs of an account see them, and one tab at a time sends
 * each: it takes the lock, reads the edit again and sends what it finds, because
 * another tab may have added to it, stored it or given it up since.
 */
import type { Fields } from "./rowMerge";
import { storeText } from "./signedOut";
import { storedKeys } from "../utils/storageKeys";

/** One edit, in the form that also survives a reload. */
export interface Edit {
  key: string;
  userId: string;
  table: string;
  id: string;
  changes: Fields;
  /** The copies of those fields the user can have been looking at. */
  known: Fields[];
  at: string;
  /** It was sent before, so the database may hold these values already. */
  sent?: true;
}

const PREFIX = "rq:unsaved-edit:";
const prefixOf = (userId: string) => `${PREFIX}${userId}:`;
const nameOf = (edit: Edit) => `${prefixOf(edit.userId)}${edit.key}`;

/** The text this tab last wrote or read of each edit that other tabs can see. */
const shared = new Map<string, string>();
/** Edits only this tab holds, because storage is full or unavailable. */
const unkept = new Set<string>();

export const isShared = (edit: Edit) => shared.has(edit.key);
export const unkeptCount = () => unkept.size;

function parse(text: string | null): Edit | null {
  try {
    const edit = JSON.parse(text ?? "null") as Edit | null;
    return edit?.key && edit.userId && edit.table && edit.id && edit.changes && Array.isArray(edit.known) ? edit : null;
  } catch {
    return null;
  }
}

export function keep(edit: Edit): void {
  const text = JSON.stringify(edit);
  try {
    storeText(edit.userId, nameOf(edit), text);
    shared.set(edit.key, text);
    unkept.delete(edit.key);
  } catch {
    // An older version must not be sent from another tab in place of this one.
    forget(edit);
    unkept.add(edit.key);
  }
}

export function forget(edit: Edit): void {
  shared.delete(edit.key);
  unkept.delete(edit.key);
  try {
    localStorage.removeItem(nameOf(edit));
  } catch {
    // Nothing was kept.
  }
}

/** The edit as it is now: another tab's version if that is newer, null if it is settled. */
export function latest(edit: Edit): Edit | null {
  const seen = shared.get(edit.key);
  if (seen === undefined) return edit;
  try {
    const text = localStorage.getItem(nameOf(edit));
    if (text === seen) return edit;
    const stored = parse(text);
    if (stored && text) shared.set(edit.key, text);
    return stored;
  } catch {
    return edit;
  }
}

const keptKeys = (userId: string) => storedKeys(prefixOf(userId));
export const keptIds = (userId: string) => keptKeys(userId).map((name) => name.slice(prefixOf(userId).length));

/** Oldest first. */
export function readKept(userId: string): Edit[] {
  return keptKeys(userId).flatMap((name) => {
    const text = localStorage.getItem(name);
    const edit = parse(text);
    if (!text || edit?.userId !== userId) return [];
    // A save here may hold an older version. It has yet to see this one.
    if (!shared.has(edit.key)) shared.set(edit.key, text);
    return [edit];
  }).sort((a, b) => (a.at < b.at ? -1 : 1));
}

/** Throws if storage does, so a caller promising removal can tell. */
export function removeKeptEdits(userId: string): void {
  keptKeys(userId).forEach((name) => localStorage.removeItem(name));
}

/** Drop what this tab remembers. What is stored stays, for its account. */
export function forgetKeptHere(): void {
  shared.clear();
  unkept.clear();
}

/**
 * Run `send` while no other tab sends an edit of the same record. Without Web
 * Locks two tabs can send the same version twice, which changes nothing: each
 * request names the revision it replaces, and the edit is read again before any
 * further one.
 */
export function withRecordLock(edit: Edit, send: () => Promise<boolean>): Promise<boolean> {
  const locks = (navigator as Partial<Navigator>).locks;
  if (!locks || !isShared(edit)) return send();
  return locks.request(`rq:save:${edit.table}:${edit.id}`, send);
}

/** Another tab added, changed or (null) settled an edit. */
export function onKeptElsewhere(listener: (key: string, edit: Edit | null) => void): void {
  window.addEventListener("storage", ({ key, newValue }) => {
    if (key?.startsWith(PREFIX)) listener(key.slice(key.lastIndexOf(":") + 1), parse(newValue));
  });
}
