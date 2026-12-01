import { demoSupabase } from "../lib/demoSupabase";
import { supabase } from "../lib/supabase";
import { selectLibraryRows } from "../lib/apiGateway";
import { cacheKeyForList, writeListCache } from "../lib/idbCache";
import { XP_REWARDS } from "../utils/gamification";
import { preferNewerByUpdatedAt } from "../utils/collections";
import { useEntityCrud, type AppStoreState } from "./useEntityCrud";
import { useAppStore } from "../store/appStore";
import type { Note } from "../types/database";

export const NOTE_TITLE_MAX_LENGTH = 255;
export const NOTE_BODY_MAX_LENGTH = 100000;
export type NoteEditSnapshot = Pick<Note, "title" | "markdown_body">;

type NoteInsertPayload = Pick<Note, "user_id" | "markdown_body" | "tags"> &
  Partial<Pick<Note, "title" | "linked_entity_ids">>;

const selectNotes = (state: AppStoreState) => state.notes;
const selectSetNotes = (state: AppStoreState) => state.setNotes;
const selectNotesLoading = (state: AppStoreState) => state.notesLoading;
const selectSelectedNote = (state: AppStoreState) => state.selectedNote;
const selectSetSelectedNote = (state: AppStoreState) => state.setSelectedNote;

export function useNotes(userId: string | undefined) {
  const crud = useEntityCrud<Note, Partial<Note>, NoteEditSnapshot>({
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
    update: (supabase as unknown) === demoSupabase ? async (id, payload, loadedEdit) => {
      const query = demoSupabase.from("notes")
        .update(payload)
        .eq("id", id)
        .eq("user_id", userId);
      if (loadedEdit) query.expectLoadedEdit(loadedEdit);
      const { error } = await query;
      return { data: null, error };
    } : undefined,
    onSnapshotMissing: async (setError) => {
      if (!userId) return;
      const { data, error } = await selectLibraryRows("notes", userId);
      if (error) {
        setError(error.message);
      } else {
        const state = useAppStore.getState();
        state.setNotes(preferNewerByUpdatedAt(data ?? [], state.notes));
      }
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

  return {
    notes: crud.items,
    loading: crud.loading,
    error: crud.error,
    createNote: crud.create,
    updateNote: crud.update,
    deleteNote: crud.delete,
    restoreNote: crud.restore,
  };
}
