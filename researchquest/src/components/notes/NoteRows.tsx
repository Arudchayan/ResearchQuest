import type { Note } from "../../types/database";
import { highlightMatch } from "../../utils/highlight";
import { isArchivedNote } from "../../utils/noteArchive";
import { noteExcerpt } from "../../utils/noteExcerpt";
import { displayNoteTitle } from "../../utils/text";
import { MenuItem, MenuSeparator } from "../ui/Menu";
import { Row, RowList } from "../ui/RowList";

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
const UNITS = [["year", 31_536_000], ["month", 2_592_000], ["week", 604_800], ["day", 86_400], ["hour", 3_600], ["minute", 60]] as const;

/** "2 days ago". */
export function lastEdited(date: string): string {
  const seconds = Math.max(0, (Date.now() - new Date(date).getTime()) / 1000);
  const [unit, size] = UNITS.find(([, length]) => seconds >= length) ?? ["minute", 60];
  return relative.format(-Math.floor(seconds / size), unit);
}

export interface NoteActions {
  onDuplicate: (id: string) => void;
  onArchive: (id: string) => void;
  onUnarchive: (id: string) => void;
  onDelete: (note: Note) => void;
}

/** What can be done to a note besides writing in it, from its row and from the open page. */
export function NoteMenuItems({ note, onDuplicate, onArchive, onUnarchive, onDelete }: NoteActions & { note: Note }) {
  return (
    <>
      <MenuItem onSelect={() => onDuplicate(note.id)}>Duplicate note</MenuItem>
      {isArchivedNote(note)
        ? <MenuItem onSelect={() => onUnarchive(note.id)}>Restore note</MenuItem>
        : <MenuItem onSelect={() => onArchive(note.id)}>Archive note</MenuItem>}
      <MenuSeparator />
      <MenuItem destructive onSelect={() => onDelete(note)}>Delete note</MenuItem>
    </>
  );
}

export function NoteRows({ notes, query, selectedId, picked, onOpen, onPick, ...actions }: NoteActions & {
  notes: readonly Note[];
  query: string;
  selectedId: string | undefined;
  /** Null outside selection mode. */
  picked: ReadonlySet<string> | null;
  onOpen: (note: Note) => void;
  onPick: (id: string) => void;
}) {
  return (
    <RowList label="Notes" items={notes} getKey={(note) => note.id} selectedKey={selectedId}>
      {(note) => {
        const title = displayNoteTitle(note);
        const excerpt = noteExcerpt(note.markdown_body ?? "", query);
        return (
          <Row
            label={title}
            verb="Open note"
            margin={lastEdited(note.updated_at)}
            title={highlightMatch(title, query)}
            secondary={excerpt ? highlightMatch(excerpt, query) : "No text yet"}
            selected={note.id === selectedId}
            menu={<NoteMenuItems note={note} {...actions} />}
            {...(picked
              ? { checked: picked.has(note.id), checkVerb: "Select note", onCheckedChange: () => onPick(note.id) }
              : { onOpen: () => onOpen(note) })}
          />
        );
      }}
    </RowList>
  );
}
