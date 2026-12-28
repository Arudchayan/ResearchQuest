import { useCallback, useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { clearNoteDraft, readNoteDraft, writeNoteDraft, type NoteText, type StoredNoteDraft } from "../../../utils/noteDraft";
import { saveState } from "../../../lib/rowSaves";
import { persistedNoteTitle } from "../../../utils/text";
import type { Note } from "../../../types/database";

interface NoteDraftOptions {
  readonly userId: string | undefined;
  /** The stored text this editor started from. */
  readonly baseRef: RefObject<NoteText>;
  /** The save path holds this exact text, so a second copy would only go stale. */
  readonly isHeld: boolean;
  readonly selectedNote: Note | null;
  readonly title: string;
  readonly content: string;
  readonly isDirty: boolean;
  readonly setContent: (content: string) => void;
  readonly setTitle: (title: string) => void;
}

export function useNoteDraft({ userId, baseRef, isHeld, selectedNote, title, content, isDirty, setContent, setTitle }: NoteDraftOptions) {
  // A draft left by a closed tab or failed write is offered back, never
  // applied silently. It is keyed by user and note, so another account on this
  // browser never sees it.
  const [pendingDraft, setPendingDraft] = useState<StoredNoteDraft | null>(() => {
    if (!selectedNote || !userId) return null;
    const draft = readNoteDraft(userId, selectedNote.id);
    // What is on screen can itself be waiting to be stored.
    if (draft && saveState("notes", selectedNote.id) === "idle" && draft.content === (selectedNote.markdown_body ?? "") && persistedNoteTitle(draft.title, draft.content) === (selectedNote.title ?? "")) {
      clearNoteDraft(userId, selectedNote.id, draft.token);
      return null;
    }
    return draft;
  });
  const draftNoteId = selectedNote?.id;
  const draftToken = useRef<string | null>(null);
  useEffect(() => {
    if (!draftNoteId || !userId || pendingDraft) return;
    if (isDirty && !isHeld) {
      draftToken.current = writeNoteDraft(userId, draftNoteId, { title, content, base: baseRef.current });
    } else if (!isDirty && draftToken.current && saveState("notes", draftNoteId) === "idle") {
      // The text is what is stored again: undone, or changed only for a moment while the note opened.
      clearNoteDraft(userId, draftNoteId, draftToken.current);
      draftToken.current = null;
    }
  }, [content, title, isDirty, isHeld, draftNoteId, userId, pendingDraft, baseRef]);
  const restoreDraft = useCallback(() => {
    if (!pendingDraft) return;
    // The next save compares the stored note with this, and asks if it moved on.
    baseRef.current = pendingDraft.base;
    setContent(pendingDraft.content);
    setTitle(pendingDraft.title);
    setPendingDraft(null);
  }, [pendingDraft, baseRef, setContent, setTitle]);
  const discardDraft = useCallback(() => {
    if (userId && draftNoteId && pendingDraft) clearNoteDraft(userId, draftNoteId, pendingDraft.token);
    setPendingDraft(null);
  }, [userId, draftNoteId, pendingDraft]);

  return { pendingDraft, restoreDraft, discardDraft, draftToken };
}
