import { storeText } from "./signedOut";
import { entryPrefix } from "./unsavedText";

/** The forms for something that is not a record yet. */
export type EntryKind = "idea" | "paper" | "evidence";

const keyFor = (userId: string, kind: EntryKind) => `${entryPrefix(userId)}${kind}`;

/** Kept when the session ends under an open form, until that form is opened again. */
export function keepEntry(userId: string | undefined, kind: EntryKind, entry: unknown): void {
  if (!userId) return;
  try {
    storeText(userId, keyFor(userId, kind), JSON.stringify(entry));
  } catch {
    // Storage is full or unavailable: the session is over either way.
  }
}

/** What was kept, if it still has the fields of `empty`. */
export function keptEntry<T extends object>(userId: string | undefined, kind: EntryKind, empty: T): T | null {
  try {
    const entry = JSON.parse(localStorage.getItem(keyFor(userId ?? "", kind)) ?? "null") as T | null;
    return entry && Object.keys(empty).every((key) => typeof entry[key as keyof T] === typeof empty[key as keyof T]) ? entry : null;
  } catch {
    return null;
  }
}

export function dropEntry(userId: string | undefined, kind: EntryKind): void {
  try {
    localStorage.removeItem(keyFor(userId ?? "", kind));
  } catch {
    // Nothing can have been kept.
  }
}
