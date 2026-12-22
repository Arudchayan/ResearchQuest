import type { Note } from "../types/database";

/** True once a note has been archived. Clients without the column see false. */
export function isArchivedNote(note: Pick<Note, "archived_at">): boolean {
  return Boolean(note.archived_at);
}
