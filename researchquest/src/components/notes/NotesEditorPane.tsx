import type { ReactNode } from "react";
import type { DataSyncError } from "../../store/shellStore";
import type { Note } from "../../types/database";
import { isArchivedNote } from "../../utils/noteArchive";
import { PinOffline } from "../offline/OfflinePins";
import { MarkdownEditor } from "../editor/MarkdownEditor";
import { EditorPlaceholder } from "../editor/EditorPlaceholder";
import { SyncErrorNotice } from "../layout/SyncErrorNotice";
import { Button } from "../ui/button";
import { NoteComposer } from "./NoteComposer";
import type { NoteComposeDraft } from "./noteCompose";
import type { CopyNotice } from "./useNoteDuplicate";

interface NotesEditorPaneProps {
  readonly compose: NoteComposeDraft | null;
  readonly selectedNote: Note | null;
  readonly notesSyncError: DataSyncError | null;
  readonly unavailable: boolean;
  readonly isCreating: boolean;
  readonly copyNotice: CopyNotice | null;
  /** Set while an unsaved draft is waiting behind the open note. */
  readonly onResumeDraft: (() => void) | null;
  readonly onComposeChange: (draft: NoteComposeDraft) => void;
  readonly onCreate: () => void;
  readonly onCancel: () => void;
  readonly onBackToList: () => void;
  readonly onUnarchive: (noteId: string) => void;
  readonly onOpenOriginal: (noteId: string) => void;
  readonly onDismissCopyNotice: () => void;
}

const BANNER_CLASS =
  "flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-bg-elevated px-4 py-2 text-small text-text-secondary sm:px-6";

function Banner({ children }: { readonly children: ReactNode }) {
  return <div role="status" className={BANNER_CLASS}>{children}</div>;
}

/** What the editor pane shows: a draft being composed, the open note, or a placeholder. */
export function NotesEditorPane(props: NotesEditorPaneProps) {
  const { compose, selectedNote, notesSyncError, unavailable, isCreating, copyNotice } = props;
  if (compose) {
    return <NoteComposer draft={compose} isCreating={isCreating} onChange={props.onComposeChange} onCreate={props.onCreate} onCancel={props.onCancel} />;
  }
  const resumeBanner = props.onResumeDraft && (
    <Banner>
      <span>Your unsaved new note is kept. It has not been created.</span>
      <Button type="button" size="sm" variant="outline" onClick={props.onResumeDraft}>Resume draft</Button>
    </Banner>
  );
  if (!selectedNote) {
    return (
      <>
        {resumeBanner}
        <SyncErrorNotice error={notesSyncError} className="m-4 shrink-0 lg:hidden" />
        <EditorPlaceholder onBackToList={props.onBackToList} unavailable={unavailable} />
      </>
    );
  }
  const copyOfOriginal = copyNotice?.copyId === selectedNote.id ? copyNotice : null;
  // Banners are siblings, not a wrapper: the editor keeps its place in the
  // pane (same layout as without them) and is never remounted by one appearing.
  return (
    <>
      {resumeBanner}
      {isArchivedNote(selectedNote) && (
        <Banner>
          <span>This note is archived. It stays linked and searchable, but is out of your active notes.</span>
          <Button type="button" size="sm" variant="outline" onClick={() => props.onUnarchive(selectedNote.id)}>Restore note</Button>
        </Banner>
      )}
      {copyOfOriginal && (
        <Banner>
          <span>
            You are editing a copy of “{copyOfOriginal.originalTitle}”. Changes here do not affect the original, which is unchanged.
          </span>
          <span className="flex gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => props.onOpenOriginal(copyOfOriginal.originalId)}>Open original</Button>
            <Button type="button" size="sm" variant="ghost" onClick={props.onDismissCopyNotice}>Dismiss</Button>
          </span>
        </Banner>
      )}
      <MarkdownEditor key={selectedNote.id} onBackToList={props.onBackToList} />
      {/* After the editor, so keyboard order into it is unchanged. */}
      <div className="shrink-0 px-4 py-1"><PinOffline kind="note" record={selectedNote} /></div>
    </>
  );
}
