import { useCallback, useState } from "react";
import { toast } from "sonner";
import { NOTE_TITLE_MAX_LENGTH } from "../../hooks/useNotes";
import { useAppStore } from "../../store/appStore";
import type { Note } from "../../types/database";
import { displayNoteTitle } from "../../utils/text";

/** The copy that was just made, and the note it was copied from. */
export interface CopyNotice {
  readonly copyId: string;
  readonly originalId: string;
  readonly originalTitle: string;
}

interface NoteDuplicateOptions {
  readonly createNote: (input: Partial<Note>) => Promise<Note | null>;
  readonly openNote: (note: Note) => void;
}

/**
 * Branches a note into a new, independent draft. The copy gets a new ID and
 * "(copy)" title and keeps the text, tags and linked papers, so an alternate
 * synthesis starts from the same material. It starts active, and topic
 * membership is not carried over. The original is never touched.
 */
export function useNoteDuplicate({ createNote, openNote }: NoteDuplicateOptions) {
  const [copyNotice, setCopyNotice] = useState<CopyNotice | null>(null);

  const duplicateNote = useCallback(async (noteId: string) => {
    const original = useAppStore.getState().notes.find((note) => note.id === noteId);
    if (!original) return;
    const originalTitle = displayNoteTitle(original);
    const copy = await createNote({
      title: `${originalTitle} (copy)`.slice(0, NOTE_TITLE_MAX_LENGTH),
      markdown_body: original.markdown_body,
      tags: [...(original.tags ?? [])],
      ...(original.linked_entity_ids?.length ? { linked_entity_ids: [...original.linked_entity_ids] } : {}),
    });
    if (!copy) return;
    setCopyNotice({ copyId: copy.id, originalId: original.id, originalTitle });
    openNote(copy);
    toast.success(`Copy of “${originalTitle}” created`, { description: "The original note is unchanged." });
  }, [createNote, openNote]);

  return { duplicateNote, copyNotice, dismissCopyNotice: useCallback(() => setCopyNotice(null), []) };
}
