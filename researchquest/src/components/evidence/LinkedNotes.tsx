import type { ReactNode } from "react";

import { pathForView } from "../../lib/softNavigation";
import type { Note } from "../../types/database";
import { displayNoteTitle } from "../../utils/text";
import { Section } from "../ui/Section";

const edited = (date: string) => new Date(date).toLocaleDateString(undefined, { dateStyle: "medium" });

/** The notes written about the open record. `action` starts another one. */
export function LinkedNotes({ title, notes, action }: { title: string; notes: readonly Note[]; action: ReactNode }) {
  return (
    <Section title={title} count={notes.length} action={action}>
      {notes.length > 0 && (
        <ul aria-label={title} className="flex flex-col gap-2">
          {notes.map((note) => (
            <li key={note.id}>
              <a href={pathForView("notes", note.id)} className="wrap-break-word text-primary-500 underline-offset-2 hover:underline">{displayNoteTitle(note)}</a>
              <p className="text-caption text-text-secondary">
                Edited {edited(note.updated_at)}{note.tags?.includes("draft") && ", draft"}{note.archived_at && ", archived"}
              </p>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
