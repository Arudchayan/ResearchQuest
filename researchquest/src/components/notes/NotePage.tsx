import { usingKeyboard } from "../../lib/recordFocus";
import type { Note } from "../../types/database";
import { isArchivedNote } from "../../utils/noteArchive";
import { MarkdownEditor } from "../editor/MarkdownEditor";
import { OfflineMenuItems, offlineNote, useOfflineCopy } from "../offline/OfflinePins";
import { Button } from "../ui/button";
import { useRecordPane } from "../ui/SplitView";
import { NoteMenuItems, type NoteActions } from "./NoteRows";
import { ResumeDraftBanner } from "./ResumeDraftBanner";
import type { CopyNotice } from "./useNoteDuplicate";

const BANNER = "gutter flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-bg-elevated py-2 text-small";

interface NotePageProps extends NoteActions {
  readonly note: Note;
  /** Opened with a pointer: the cursor goes straight into the text. */
  readonly cursorInText: boolean;
  readonly onClose: () => void;
  readonly copyNotice: CopyNotice | null;
  readonly onDismissCopyNotice: () => void;
  readonly onOpenOriginal: (id: string) => void;
  /** Set while an unsaved draft is waiting behind the open note. */
  readonly onResumeDraft: (() => void) | null;
}

/** The open note: a page to write on. */
export function NotePage({ note, cursorInText, onClose, copyNotice, onDismissCopyNotice, onOpenOriginal, onResumeDraft, ...actions }: NotePageProps) {
  const { ref, beside, close } = useRecordPane(note.id, onClose, (besideList) => {
    const keyboard = usingKeyboard();
    if (cursorInText || (besideList && !keyboard)) return;
    // A tap must not focus a field: that would raise the on-screen keyboard over the note.
    ref.current?.querySelector<HTMLElement>(keyboard ? "[data-view-heading]" : '[aria-label="Back to notes"]')?.focus({ preventScroll: true });
  });
  const offline = useOfflineCopy("note", note);
  const copy = copyNotice?.copyId === note.id ? copyNotice : null;

  return (
    <section ref={ref} aria-label="Note" className={beside ? "flex min-w-0 flex-1 flex-col border-l border-border-subtle" : "absolute inset-0 flex min-w-0 flex-col"}>
      <MarkdownEditor
        key={note.id}
        onClose={close}
        beside={beside}
        cursorInText={cursorInText}
        offline={offlineNote(offline)}
        menu={<><OfflineMenuItems copy={offline} /><NoteMenuItems note={note} {...actions} /></>}
        // Siblings of the text, so a notice appearing never remounts the editor.
        notices={(
          <>
            {!beside && onResumeDraft && <ResumeDraftBanner onResume={onResumeDraft} />}
            {isArchivedNote(note) && (
              <div role="status" className={BANNER}>
                <span>This note is archived. It stays linked and searchable, but is out of your active notes.</span>
                <Button type="button" variant="outline" onClick={() => actions.onUnarchive(note.id)}>Restore note</Button>
              </div>
            )}
            {copy && (
              <div role="status" className={BANNER}>
                <span>You are editing a copy of “{copy.originalTitle}”. Changes here do not affect the original, which is unchanged.</span>
                <span className="flex gap-2">
                  <Button type="button" variant="outline" onClick={() => onOpenOriginal(copy.originalId)}>Open original</Button>
                  <Button type="button" variant="ghost" onClick={onDismissCopyNotice}>Dismiss</Button>
                </span>
              </div>
            )}
          </>
        )}
      />
    </section>
  );
}
