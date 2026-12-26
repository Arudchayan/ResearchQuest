import { useCallback } from "react";
import { toast } from "sonner";
import { cacheKeyForList, writeListCache } from "../lib/idbCache";
import { appendUniqueId } from "../utils/collections";
import { XP_REWARDS } from "../utils/gamification";
import { storedCopy } from "../lib/rowSaves";
import { NOTES } from "../lib/rowTables";
import { useEntityCrud, type AppStoreState } from "./useEntityCrud";
import { useAppStore } from "../store/appStore";
import type { Note } from "../types/database";

export const NOTE_TITLE_MAX_LENGTH = 255;
export const NOTE_BODY_MAX_LENGTH = 100000;

type NoteInsertPayload = Pick<Note, "user_id" | "markdown_body" | "tags"> &
  Partial<Pick<Note, "title" | "linked_entity_ids">>;

const selectNotes = (state: AppStoreState) => state.notes;
const selectSetNotes = (state: AppStoreState) => state.setNotes;
const selectNotesLoading = (state: AppStoreState) => state.notesLoading;
const selectSelectedNote = (state: AppStoreState) => state.selectedNote;
const selectSetSelectedNote = (state: AppStoreState) => state.setSelectedNote;

/** `keepText`: store the text elsewhere when the note itself is gone. */
export interface NoteUpdateOptions {
  keepText?: () => void;
}

export function useNotes(userId: string | undefined) {
  const crud = useEntityCrud<Note, Partial<Note>, NoteUpdateOptions>({
    userId,
    items: selectNotes,
    setItems: selectSetNotes,
    loading: selectNotesLoading,
    selected: selectSelectedNote,
    setSelected: selectSetSelectedNote,
    entityLabel: "Note",
    entityPlural: "notes",
    createVerb: "create",
    table: NOTES,
    clientAssignedId: true,
    deferSelectionClear: true,
    onError: (op, error, setError, options) => {
      const detail = error?.message || "Unknown error occurred";
      if (op === "restore") {
        toast.error(`Failed to restore note: ${detail}`);
        return;
      }
      // A database that predates the archive column rejects the field itself.
      const archiveUnavailable = op === "update" && /archived_at/.test(detail) &&
        (error?.code === "PGRST204" || error?.code === "42703");
      const message = {
        create: `Failed to create note: ${detail}`,
        update: archiveUnavailable
          ? "Archiving needs a database update that has not been applied yet. The note was not changed."
          : `Failed to update note: ${detail}`,
        // The row is back in the list and stays open; say so.
        delete: `Failed to delete note: ${detail}. The note was kept.`,
      }[op];
      setError(message);
      if (error?.code === "PGRST116" && options?.keepText) {
        toast.error(message, { duration: Infinity, action: { label: "Save as a new note", onClick: options.keepText } });
      } else toast.error(message);
    },
    prepareCreate: (noteData, uid, fail) => {
      if (noteData.markdown_body === undefined) {
        fail("Note content is required");
        return null;
      }

      if (noteData.markdown_body.length > NOTE_BODY_MAX_LENGTH) {
        fail(
          `Note content exceeds ${NOTE_BODY_MAX_LENGTH.toLocaleString()} characters`,
        );
        return null;
      }

      const cleanData: NoteInsertPayload = {
        user_id: uid,
        markdown_body: noteData.markdown_body,
        tags: Array.isArray(noteData.tags) ? noteData.tags : [],
      };

      if (noteData.title && noteData.title.trim()) {
        if (noteData.title.length > NOTE_TITLE_MAX_LENGTH) {
          fail(`Note title exceeds ${NOTE_TITLE_MAX_LENGTH} characters`);
          return null;
        }
        cleanData.title = noteData.title.trim();
      }
      if (
        noteData.linked_entity_ids &&
        Array.isArray(noteData.linked_entity_ids) &&
        noteData.linked_entity_ids.length > 0
      ) {
        cleanData.linked_entity_ids = noteData.linked_entity_ids;
      }

      return cleanData;
    },
    prepareUpdate: (_current, updates, fail) => {
      if (updates.title && updates.title.length > NOTE_TITLE_MAX_LENGTH) {
        fail(`Note title exceeds ${NOTE_TITLE_MAX_LENGTH} characters`);
        return null;
      }

      if (
        updates.markdown_body &&
        updates.markdown_body.length > NOTE_BODY_MAX_LENGTH
      ) {
        fail(
          `Note content exceeds ${NOTE_BODY_MAX_LENGTH.toLocaleString()} characters`,
        );
        return null;
      }

      return updates;
    },
    // Archiving or restoring is housekeeping, not writing.
    xpUpdateApplies: (payload) => !("archived_at" in payload),
    xpCreate: { reward: XP_REWARDS.CREATE_NOTE, action: "create_note" },
    xpUpdate: {
      reward: XP_REWARDS.UPDATE_NOTE,
      action: "update_note",
      skipXpToast: true,
    },
    afterUpdateSuccess: (uid) => {
      void writeListCache(
        cacheKeyForList("notes", uid),
        // An edit that can still fail must not come back from the cache as stored.
        useAppStore.getState().notes.map((note) => storedCopy("notes", note)),
      );
    },
  });

  const { update } = crud;
  const archiveNote = useCallback(
    (noteId: string) => update(noteId, { archived_at: new Date().toISOString() }),
    [update],
  );
  const unarchiveNote = useCallback(
    (noteId: string) => update(noteId, { archived_at: null }),
    [update],
  );

  const setPaperLinked = useCallback(
    (noteId: string, paperId: string, linked: boolean) => {
      const ids = NOTES.read(noteId)?.linked_entity_ids ?? [];
      return update(noteId, {
        linked_entity_ids: linked ? appendUniqueId(ids, paperId).next : ids.filter((id) => id !== paperId),
      });
    },
    [update],
  );

  return {
    notes: crud.items,
    loading: crud.loading,
    error: crud.error,
    createNote: crud.create,
    updateNote: crud.update,
    saveNote: crud.save,
    deleteNote: crud.delete,
    restoreNote: crud.restore,
    archiveNote,
    unarchiveNote,
    setPaperLinked,
  };
}
