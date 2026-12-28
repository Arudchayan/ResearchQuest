import { storedKeys } from "../utils/storageKeys";
import { storeText } from "./signedOut";
import { entryPrefix } from "./unsavedText";

/** The forms for something that is not a record yet. */
export type EntryKind = "idea" | "paper" | "evidence";

export interface Kept<T> {
  key: string;
  entry: T;
}

const prefixFor = (userId: string, kind: EntryKind) => `${entryPrefix(userId)}${kind}:`;

const read = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

/**
 * Kept when the session ends under an open form, until that form is opened
 * again. Each has its own place: another tab, or a later session that ends too,
 * adds one and replaces none.
 */
export function keepEntry(userId: string | undefined, kind: EntryKind, entry: unknown): void {
  if (!userId) return;
  const text = JSON.stringify(entry);
  const prefix = prefixFor(userId, kind);
  try {
    if (storedKeys(prefix).some((key) => read(key) === text)) return;
    storeText(userId, `${prefix}${String(Date.now()).padStart(15, "0")}-${crypto.randomUUID()}`, text);
  } catch {
    // Storage is full or unavailable: the session is over either way.
  }
}

/** What was kept, last first, as far as it still has the fields of `empty`. */
export function keptEntries<T extends object>(userId: string | undefined, kind: EntryKind, empty: T): Kept<T>[] {
  if (!userId) return [];
  let keys: string[];
  try {
    keys = storedKeys(prefixFor(userId, kind)).sort().reverse();
  } catch {
    return [];
  }
  return keys.flatMap((key) => {
    try {
      const entry = JSON.parse(read(key) ?? "null") as T | null;
      const whole = entry && Object.keys(empty).every((field) => typeof entry[field as keyof T] === typeof empty[field as keyof T]);
      return whole ? { key, entry } : [];
    } catch {
      return [];
    }
  });
}

export function dropEntry(kept: Pick<Kept<unknown>, "key">): void {
  try {
    localStorage.removeItem(kept.key);
  } catch {
    // Nothing can have been kept.
  }
}
