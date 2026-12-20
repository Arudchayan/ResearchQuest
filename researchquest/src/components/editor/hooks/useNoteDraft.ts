import { useCallback, useEffect, useState } from "react";
import { clearNoteDraft, readNoteDraft, writeNoteDraft, type NoteDraft } from "../../../utils/noteDraft";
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
  const [pendingDraft, setPendingDraft] = useState<NoteDraft | null>(() => {
    if (!selectedNote || !userId) return null;
    const draft = readNoteDraft(userId, selectedNote.id);
    if (draft && draft.content === (selectedNote.markdown_body ?? "") && persistedNoteTitle(draft.title, draft.content) === (selectedNote.title ?? "")) {
      clearNoteDraft(userId, selectedNote.id);
      return null;
    }
    return draft;
  });
  const draftNoteId = selectedNote?.id;
  useEffect(() => {
    if (!draftNoteId || !userId || pendingDraft || !isDirty) return;
    writeNoteDraft(userId, draftNoteId, { title, content });
  }, [content, title, isDirty, draftNoteId, userId, pendingDraft]);
  const restoreDraft = useCallback(() => {
    if (!pendingDraft) return;
    setContent(pendingDraft.content);
    setTitle(pendingDraft.title);
    setPendingDraft(null);
  }, [pendingDraft, setContent, setTitle]);
  const discardDraft = useCallback(() => {
    if (userId && draftNoteId) clearNoteDraft(userId, draftNoteId);
    setPendingDraft(null);
  }, [userId, draftNoteId]);

  return { pendingDraft, restoreDraft, discardDraft };
}
