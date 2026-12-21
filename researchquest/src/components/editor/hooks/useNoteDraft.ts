import { useCallback, useEffect, useRef, useState } from "react";
import { clearNoteDraft, readNoteDraft, writeNoteDraft, type StoredNoteDraft } from "../../../utils/noteDraft";
import { persistedNoteTitle } from "../../../utils/text";
import type { Note } from "../../../types/database";

interface NoteDraftOptions {
  readonly userId: string | undefined;
  readonly selectedNote: Note | null;
  readonly title: string;
  readonly content: string;
  readonly isDirty: boolean;
  readonly setContent: (content: string) => void;
  readonly setTitle: (title: string) => void;
}

export function useNoteDraft({ userId, selectedNote, title, content, isDirty, setContent, setTitle }: NoteDraftOptions) {
  // A draft left by a closed tab or failed write is offered back, never
  // applied silently. It is keyed by user and note, so another account on this
  // browser never sees it.
  const [pendingDraft, setPendingDraft] = useState<StoredNoteDraft | null>(() => {
    if (!selectedNote || !userId) return null;
    const draft = readNoteDraft(userId, selectedNote.id);
    if (draft && draft.content === (selectedNote.markdown_body ?? "") && persistedNoteTitle(draft.title, draft.content) === (selectedNote.title ?? "")) {
      clearNoteDraft(userId, selectedNote.id, draft.token);
      return null;
    }
    return draft;
  });
  const draftNoteId = selectedNote?.id;
  const draftToken = useRef<string | null>(null);
  useEffect(() => {
    if (!draftNoteId || !userId || pendingDraft || !isDirty) return;
    draftToken.current = writeNoteDraft(userId, draftNoteId, { title, content });
  }, [content, title, isDirty, draftNoteId, userId, pendingDraft]);
  const restoreDraft = useCallback(() => {
    if (!pendingDraft) return;
    setContent(pendingDraft.content);
    setTitle(pendingDraft.title);
    setPendingDraft(null);
  }, [pendingDraft, setContent, setTitle]);
  const discardDraft = useCallback(() => {
    if (userId && draftNoteId && pendingDraft) clearNoteDraft(userId, draftNoteId, pendingDraft.token);
    setPendingDraft(null);
  }, [userId, draftNoteId, pendingDraft]);

  return { pendingDraft, restoreDraft, discardDraft, draftToken };
}
