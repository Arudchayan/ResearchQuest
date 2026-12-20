/**
 * Per-user, per-note local draft. Written while an edit has no acknowledged
 * save yet, so a closed tab or failed write can offer the exact text back.
 */
export interface NoteDraft {
  readonly title: string;
  readonly content: string;
}

const draftKey = (userId: string, noteId: string) => `rq:note-draft:${userId}:${noteId}`;

export function readNoteDraft(userId: string, noteId: string): NoteDraft | null {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(draftKey(userId, noteId)) ?? "null");
    if (!parsed || typeof parsed !== "object") return null;
    const { title, content } = parsed as Record<string, unknown>;
    return typeof title === "string" && typeof content === "string" ? { title, content } : null;
  } catch {
    return null;
  }
}

export function writeNoteDraft(userId: string, noteId: string, draft: NoteDraft): void {
  try {
    localStorage.setItem(draftKey(userId, noteId), JSON.stringify(draft));
  } catch {
    // Quota or private mode: the draft stays in memory only.
  }
}

export function clearNoteDraft(userId: string, noteId: string): void {
  try {
    localStorage.removeItem(draftKey(userId, noteId));
  } catch {
    // Nothing to clear.
  }
}
