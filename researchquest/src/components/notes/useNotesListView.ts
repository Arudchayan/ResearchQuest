import { useCallback, useEffect, useMemo, useState } from "react";
import type { Note } from "../../types/database";
import { isArchivedNote } from "../../utils/noteArchive";

export type NotesListView = "active" | "archived";

/**
 * Which side of the library the notes list shows. Archived notes stay in the
 * store (backups, links and search still see them); the list shows one side.
 */
export function useNotesListView(notes: Note[], selectedNote: Note | null, onViewChange: () => void) {
  const [listView, setListViewState] = useState<NotesListView>("active");
  const setListView = useCallback((next: NotesListView) => {
    setListViewState(next);
    onViewChange();
  }, [onViewChange]);
  const archivedCount = useMemo(() => notes.filter(isArchivedNote).length, [notes]);
  const viewNotes = useMemo(
    () => notes.filter((note) => isArchivedNote(note) === (listView === "archived")),
    [notes, listView],
  );
  // Opening an archived note by link, or archiving the open one, shows it where it now lives.
  const openArchived = selectedNote ? isArchivedNote(selectedNote) : false;
  useEffect(() => {
    if (openArchived) setListView("archived");
  }, [openArchived, selectedNote?.id, setListView]);

  return { listView, setListView, archivedCount, viewNotes };
}
