import { useCallback } from "react";
import { toast } from "sonner";

interface NoteArchiveOptions {
  readonly archiveNote: (noteId: string) => Promise<boolean>;
  readonly unarchiveNote: (noteId: string) => Promise<boolean>;
}

/** Archive and restore with feedback. The note keeps its ID and link. */
export function useNoteArchive({ archiveNote, unarchiveNote }: NoteArchiveOptions) {
  // Stable, fire-and-forget callbacks so memoized note cards do not re-render.
  const handleUnarchive = useCallback((noteId: string) => {
    void unarchiveNote(noteId).then((restored) => {
      if (restored) toast.success("Note restored to your active notes");
    });
  }, [unarchiveNote]);

  const handleArchive = useCallback((noteId: string) => {
    void archiveNote(noteId).then((archived) => {
      if (!archived) return;
      toast.success("Note archived", {
        description: "Find it under Archived in the notes list.",
        action: { label: "Undo", onClick: () => void unarchiveNote(noteId) },
      });
    });
  }, [archiveNote, unarchiveNote]);

  return { handleArchive, handleUnarchive };
}
