import type { NoteComposeDraft } from "../components/notes/noteCompose";
import { storeText } from "../lib/signedOut";
import { storedKeys } from "./storageKeys";

/**
 * Per-user, per-note local draft. Written while an edit has no acknowledged
 * save yet, so a closed tab or failed write can offer the exact text back.
 */
export interface NoteText {
  readonly title: string;
  readonly content: string;
}

export interface NoteDraft extends NoteText {
  /**
   * The stored text the draft was typed over. A stored note that says something
   * else now was changed elsewhere, and restoring must not replace that unseen.
   * Drafts from before this was recorded have none, so they count as outdated.
   */
  readonly base: NoteText;
  readonly savedAt: string | null;
}

export type StoredNoteDraft = NoteDraft & { readonly token: string };

const draftPrefix = (userId: string) => `rq:note-draft:${userId}:`;
const draftKey = (userId: string, noteId: string) => `${draftPrefix(userId)}${noteId}`;

const isNoteText = (value: unknown): value is NoteText => {
  const { title, content } = (value ?? {}) as Record<string, unknown>;
  return typeof title === "string" && typeof content === "string";
};

export function readNoteDraft(userId: string, noteId: string): StoredNoteDraft | null {
  try {
    const token = localStorage.getItem(draftKey(userId, noteId));
    if (token === null) return null;
    const parsed: unknown = JSON.parse(token);
    if (!parsed || typeof parsed !== "object") return null;
    const { title, content, base, savedAt } = parsed as Record<string, unknown>;
    if (typeof title !== "string" || typeof content !== "string") return null;
    return {
      title, content, token,
      base: isNoteText(base) ? base : { title: "", content: "" },
      savedAt: typeof savedAt === "string" ? savedAt : null,
    };
  } catch {
    return null;
  }
}

export function writeNoteDraft(userId: string, noteId: string, draft: Omit<NoteDraft, "savedAt">): string | null {
  try {
    const token = JSON.stringify({ ...draft, savedAt: new Date().toISOString(), revision: crypto.randomUUID() });
    storeText(userId, draftKey(userId, noteId), token);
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

/** Reserved key for the one unsaved new note (#1138); no note ID is "compose". */
const COMPOSE = "compose";

/** Every note one account has an unsaved draft of on this device. */
export function readNoteDrafts(userId: string): [noteId: string, draft: StoredNoteDraft][] {
  return storedKeys(draftPrefix(userId)).flatMap((key) => {
    const noteId = key.slice(draftPrefix(userId).length);
    const draft = noteId === COMPOSE ? null : readNoteDraft(userId, noteId);
    return draft ? [[noteId, draft]] : [];
  });
}

export function readComposeDraft(userId: string): { draft: NoteComposeDraft; token: string } | null {
  try {
    const token = localStorage.getItem(draftKey(userId, COMPOSE));
    if (token === null) return null;
    const { origin, title, body, baseTitle, baseBody } = JSON.parse(token) as Record<string, unknown>;
    if (typeof origin !== "string" || typeof title !== "string" || typeof body !== "string"
      || typeof baseTitle !== "string" || typeof baseBody !== "string") return null;
    return { draft: { origin, title, body, baseTitle, baseBody }, token };
  } catch {
    return null;
  }
}

/** Returns what was stored, or null when the browser would not store it. */
export function writeComposeDraft(userId: string, draft: NoteComposeDraft): string | null {
  try {
    const token = JSON.stringify(draft);
    storeText(userId, draftKey(userId, COMPOSE), token);
    return token;
  } catch {
    return null;
  }
}

/** Removes only the copy this tab wrote or read, not another tab's newer one. */
export function clearComposeDraft(userId: string, token: string | null): void {
  clearNoteDraft(userId, COMPOSE, token);
}

/** Remove every draft one account left on this device. Throws if storage does. */
export function removeAllNoteDrafts(userId: string): void {
  storedKeys(draftPrefix(userId)).forEach((key) => localStorage.removeItem(key));
}
