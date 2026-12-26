import { useCallback } from "react";
import { toast } from "sonner";
import { selectLibraryItem } from "../lib/libraryQueries";
import { cacheKeyForList, writeListCache } from "../lib/idbCache";
import { appendUniqueId } from "../utils/collections";
import { XP_REWARDS } from "../utils/gamification";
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

export function useNotes(userId: string | undefined) {
  const crud = useEntityCrud<Note, Partial<Note>>({
    userId,
    items: selectNotes,
    setItems: selectSetNotes,
    loading: selectNotesLoading,
    selected: selectSelectedNote,
    setSelected: selectSetSelectedNote,
    entityLabel: "Note",
    entityPlural: "notes",
    createVerb: "create",
    tableName: "notes",
    clientAssignedId: true,
    deferSelectionClear: true,
    onError: (op, error, setError, toastOptions) => {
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
      toast.error(message, toastOptions);
    },
    onSnapshotMissing: () => useAppStore.getState().retryDataSync("notes"),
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
        useAppStore.getState().notes,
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

  // The open note keeps the reader's draft, so its links can be older than the
  // stored ones. Start from those, or linking one paper would drop others.
  const setPaperLinked = useCallback(
    async (noteId: string, paperId: string, linked: boolean) => {
      if (!userId) return false;
      const { data, error } = await selectLibraryItem<Note>("notes", userId, noteId);
      if (error || !data) {
        toast.error(`The paper link was not ${linked ? "added" : "removed"}. Try again.`);
        return false;
      }
      const ids = data.linked_entity_ids ?? [];
      return update(noteId, {
        linked_entity_ids: linked ? appendUniqueId(ids, paperId).next : ids.filter((id) => id !== paperId),
      });
    },
    [update, userId],
  );

  return {
    notes: crud.items,
    loading: crud.loading,
    error: crud.error,
    createNote: crud.create,
    updateNote: crud.update,
    deleteNote: crud.delete,
    restoreNote: crud.restore,
    archiveNote,
    unarchiveNote,
    setPaperLinked,
  };
}
