import { useCallback, type MutableRefObject, type RefObject } from "react";
import type { EditorView } from "@codemirror/view";
import { NOTE_BODY_MAX_LENGTH } from "../../../hooks/useNotes";
import { useAppStore } from "../../../store/appStore";
import { appendUniqueId } from "../../../utils/collections";
import type { Note, Paper } from "../../../types/database";
import type { useFormatting } from "./useFormatting";

interface CitationInsertOptions {
  readonly editorViewRef: MutableRefObject<EditorView | null>;
  readonly pendingClips: RefObject<Array<{ noteId: string; paperId: string; clip: string }>>;
  readonly handleCitationSelect: ReturnType<typeof useFormatting>["handleCitationSelect"];
  readonly setCitationPickerOpen: (open: boolean) => void;
  readonly updateNote: (noteId: string, updates: Partial<Note>) => Promise<boolean>;
}

/**
 * Puts a picked citation or evidence clip into the note and links its paper.
 * A clip is linked by the save that stores it, so it is only queued here.
 */
export function useCitationInsert({ editorViewRef, pendingClips, handleCitationSelect, setCitationPickerOpen, updateNote }: CitationInsertOptions) {
  return useCallback(
    (citation: string, paper: Paper, append?: boolean, replaceSelection?: boolean) => {
      const note = useAppStore.getState().selectedNote;
      if (append) {
        const end = editorViewRef.current?.state.doc.length;
        if (!note || end === undefined || end + (end ? 2 : 0) + citation.length + 1 > NOTE_BODY_MAX_LENGTH) {
          return false;
        }
        pendingClips.current.push({ noteId: note.id, paperId: paper.id, clip: citation });
        handleCitationSelect(citation, setCitationPickerOpen, true);
        return true;
      }
      handleCitationSelect(citation, setCitationPickerOpen, false, replaceSelection);
      if (!note) return;
      const { next, changed } = appendUniqueId(note.linked_entity_ids, paper.id);
      if (!changed) return;
      void updateNote(note.id, { linked_entity_ids: next });
    },
    [editorViewRef, pendingClips, handleCitationSelect, setCitationPickerOpen, updateNote],
  );
}
