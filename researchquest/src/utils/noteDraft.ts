/**
 * Per-user, per-note local draft. Written while an edit has no acknowledged
 * save yet, so a closed tab or failed write can offer the exact text back.
 */
export interface NoteDraft {
  readonly title: string;
  readonly content: string;
}

export type StoredNoteDraft = NoteDraft & { readonly token: string };

const draftPrefix = (userId: string) => `rq:note-draft:${userId}:`;
const draftKey = (userId: string, noteId: string) => `${draftPrefix(userId)}${noteId}`;

export function readNoteDraft(userId: string, noteId: string): StoredNoteDraft | null {
  try {
    const token = localStorage.getItem(draftKey(userId, noteId));
    if (token === null) return null;
    const parsed: unknown = JSON.parse(token);
    if (!parsed || typeof parsed !== "object") return null;
    const { title, content } = parsed as Record<string, unknown>;
    return typeof title === "string" && typeof content === "string" ? { title, content, token } : null;
  } catch {
    return null;
  }
}

export function writeNoteDraft(userId: string, noteId: string, draft: NoteDraft): string | null {
  try {
    const token = JSON.stringify({ ...draft, revision: crypto.randomUUID() });
    localStorage.setItem(draftKey(userId, noteId), token);
    return token;
  } catch {
    // Quota or private mode: the draft stays in memory only.
    return null;
  }
}

/** Clear only the observed version, including a legacy record's exact bytes.
 * This guards stale completions; localStorage does not provide atomic CAS.
 */
export function clearNoteDraft(userId: string, noteId: string, token: string | null): void {
  if (token === null) return;
  try {
    const key = draftKey(userId, noteId);
    if (localStorage.getItem(key) === token) localStorage.removeItem(key);
  } catch {
    // Nothing to clear.
  }
}

/** Remove every draft one account left on this device. Throws if storage does. */
export function removeAllNoteDrafts(userId: string): void {
  for (let index = localStorage.length - 1; index >= 0; index--) {
    const key = localStorage.key(index);
    if (key?.startsWith(draftPrefix(userId))) localStorage.removeItem(key);
  }
}
