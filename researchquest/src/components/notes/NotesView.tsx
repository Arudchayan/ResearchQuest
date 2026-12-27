import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useNotes } from "../../hooks/useNotes";
import { usePrepareNoteDigest } from "./usePrepareNoteDigest";
import { useUndoDelete } from "../../hooks/useUndoDelete";
import { useAppStore } from "../../store/appStore";
import { useRouteLookupStore } from "../../store/routeLookupStore";
import { ConfirmDialog, useConfirmDialog } from "../ui/ConfirmDialog";
import type { Note } from "../../types/database";
import { navigateToView } from "../../lib/softNavigation";
import { NotesSidebar, type NoteFocusRequest } from "./NotesSidebar";
import { useNoteCompose } from "./useNoteCompose";
import { useNoteArchive } from "./useNoteArchive";
import { useNoteDuplicate } from "./useNoteDuplicate";
import { NotesEditorPane } from "./NotesEditorPane";
import { useNotesRouteSync } from "./useNotesRouteSync";

export function NotesView() {
  const { selectedNote, setSelectedNote, userId, notesSyncError } = useAppStore(
    useShallow((state) => ({
      selectedNote: state.selectedNote,
      setSelectedNote: state.setSelectedNote,
      userId: state.user?.id,
      notesSyncError: state.dataSyncErrors?.notes ?? null,
    })),
  );
  const { notes, loading: notesLoading, createNote, deleteNote, restoreNote, archiveNote, unarchiveNote } = useNotes(userId);
  const noteUnavailable = useRouteLookupStore((state) => state.unavailable?.resource === "notes");
  const [isMobileEditorOpen, setIsMobileEditorOpen] = useState(false);
  const notesListRef = useRef<HTMLElement | null>(null);
  const editorRef = useRef<HTMLElement>(null);
  const focusEditorOnOpen = useRef(false);
  const { confirm, isOpen, config } = useConfirmDialog();
  const closeNoteAfterDelete = useCallback((noteId: string) => {
    // The open note closes only once the delete is confirmed; a rejected
    // delete leaves it open (#1134).
    if (useAppStore.getState().selectedNote?.id !== noteId) return;
    setSelectedNote(null);
    setIsMobileEditorOpen(false);
    navigateToView("notes", "/notes");
  }, [setSelectedNote]);
  const { handleDeleteWithUndo } = useUndoDelete(
    async (note: Note) => {
      const deleted = await deleteNote(note.id);
      if (deleted) closeNoteAfterDelete(note.id);
      return deleted;
    },
    (note: Note) => restoreNote(note),
    { entityLabel: "Note" },
  );

  const focusNonce = useRef(0);
  const [focusRequest, setFocusRequest] = useState<NoteFocusRequest | null>(null);
  useNotesRouteSync(notes, setSelectedNote, setIsMobileEditorOpen);

  const navigateToNote = useCallback((noteId?: string) => {
    navigateToView("notes", noteId ? `/notes/${noteId}` : "/notes");
  }, []);

  const openNote = useCallback((note: Note) => {
    setSelectedNote(note);
    setIsMobileEditorOpen(true);
    navigateToNote(note.id);
  }, [navigateToNote, setSelectedNote]);
  const { duplicateNote, copyNotice, dismissCopyNotice } = useNoteDuplicate({ createNote, openNote });
  const onDraftDiscarded = useCallback(() => {
    setFocusRequest({ noteId: null, nonce: ++focusNonce.current });
  }, []);
  const { compose, hasParkedDraft, resumeDraft, setCompose, isCreating, startBlank, startTemplate, importMarkdown, openCompose, cancelCompose, leaveCompose, commitCompose } = useNoteCompose({
    userId, confirm, createNote, setSelectedNote, selectedNoteId: selectedNote?.id, openNote, onDiscarded: onDraftDiscarded,
  });

  const handlePrepareDigest = usePrepareNoteDigest(userId, isCreating, openCompose);

  const handleDeleteNote = useCallback(async (noteId: string) => {
    const shouldDelete = await confirm({
      title: "Delete note",
      message: "Are you sure you want to delete this note? You can undo this action for a short time.",
      variant: "danger",
      confirmText: "Delete",
    });
    if (!shouldDelete) return;

    const note = useAppStore.getState().notes.find((currentNote) => currentNote.id === noteId);
    if (!note) return;
    await handleDeleteWithUndo(note);
  }, [confirm, handleDeleteWithUndo]);

  const { handleArchive: handleArchiveNote, handleUnarchive: handleUnarchiveNote } = useNoteArchive({ archiveNote, unarchiveNote });

  const handleOpenOriginal = useCallback((noteId: string) => {
    const original = useAppStore.getState().notes.find((note) => note.id === noteId);
    if (original) openNote(original);
  }, [openNote]);

  const handleSelectNote = useCallback(async (note: Note, keyboardActivation: boolean) => {
    const left = leaveCompose();
    if (left !== true && !(await left)) return;
    // Only the single-pane layout hides the editor before a list selection.
    focusEditorOnOpen.current = keyboardActivation && editorRef.current?.getClientRects().length === 0;
    setSelectedNote(note);
    setIsMobileEditorOpen(true);
    navigateToNote(note.id);
  }, [leaveCompose, navigateToNote, setSelectedNote]);

  useLayoutEffect(() => {
    if (!isMobileEditorOpen || !focusEditorOnOpen.current) return;
    focusEditorOnOpen.current = false;
    editorRef.current?.focus();
  }, [isMobileEditorOpen, selectedNote?.id]);

  const handleBackToList = useCallback(() => {
    if (compose) {
      void cancelCompose();
      return;
    }
    setIsMobileEditorOpen(false);
    // Route back to /notes clears the selection via the route sync above,
    // matching browser-back behavior; mobile state is local.
    navigateToView("notes", "/notes");

    // The row may be outside the mounted virtual window, so the list resolves
    // it by ID, scrolls it into view and falls back to search.
    // With no resolved note (unavailable permalink) the list focuses Search notes.
    setFocusRequest({ noteId: selectedNote?.id ?? null, nonce: ++focusNonce.current });
  }, [cancelCompose, compose, selectedNote?.id]);

  const editorOpen = isMobileEditorOpen || compose !== null;

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-bg-base lg:flex-row">
      {/* Split-pane view without a visible header: keep a real h1 for AT/SEO
          without changing the visual design. */}
      <h1 className="sr-only">Notes</h1>
      <NotesSidebar
        key={userId ?? "signed-out"}
        notes={notes}
        selectedNote={selectedNote}
        notesLoading={notesLoading}
        notesSyncError={notesSyncError}
        isCreating={isCreating}
        isMobileEditorOpen={editorOpen}
        listRef={notesListRef}
        focusRequest={focusRequest}
        onCreateNote={() => void startBlank()}
        onPrepareDigest={(ids) => void handlePrepareDigest(ids)}
        onSelectNote={handleSelectNote}
        onDeleteNote={handleDeleteNote}
        onArchiveNote={handleArchiveNote}
        onUnarchiveNote={handleUnarchiveNote}
        onDuplicateNote={duplicateNote}
        onStartTemplate={startTemplate}
        onImportMarkdown={importMarkdown}
        onResumeDraft={hasParkedDraft ? resumeDraft : null}
      />

      <section ref={editorRef} tabIndex={-1} className={`min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden bg-bg-base lg:flex ${editorOpen ? "flex" : "hidden"}`} aria-label="Note editor">
        <NotesEditorPane
          compose={compose}
          selectedNote={selectedNote}
          notesSyncError={notesSyncError}
          unavailable={noteUnavailable && isMobileEditorOpen}
          isCreating={isCreating}
          copyNotice={copyNotice}
          onResumeDraft={hasParkedDraft ? resumeDraft : null}
          onComposeChange={setCompose}
          onCreate={() => void commitCompose()}
          onCancel={() => void cancelCompose()}
          onBackToList={handleBackToList}
          onUnarchive={handleUnarchiveNote}
          onOpenOriginal={handleOpenOriginal}
          onDismissCopyNotice={dismissCopyNotice}
        />
      </section>

      <ConfirmDialog
        isOpen={isOpen}
        onClose={config.onClose || (() => {})}
        onConfirm={config.onConfirm || (() => {})}
        title={config.title || ""}
        message={config.message || ""}
        {...(config.confirmText !== undefined ? { confirmText: config.confirmText } : {})}
        {...(config.cancelText !== undefined ? { cancelText: config.cancelText } : {})}
        {...(config.variant !== undefined ? { variant: config.variant } : {})}
        {...(config.isLoading !== undefined ? { isLoading: config.isLoading } : {})}
      />
    </div>
  );
}
