import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useNotes } from "../../hooks/useNotes";
import { useUndoDelete } from "../../hooks/useUndoDelete";
import { useAppStore } from "../../store/appStore";
import { useRouteLookupStore } from "../../store/routeLookupStore";
import { MarkdownEditor } from "../editor/MarkdownEditor";
import { EditorPlaceholder } from "../editor/EditorPlaceholder";
import { ConfirmDialog, useConfirmDialog } from "../ui/ConfirmDialog";
import type { Note } from "../../types/database";
import { parseRoute } from "../../lib/router";
import { navigateToView, subscribeSoftNavigation } from "../../lib/softNavigation";
import { NotesSidebar, type NoteFocusRequest } from "./NotesSidebar";
import { SyncErrorNotice } from "../layout/SyncErrorNotice";
import type { DataSyncError } from "../../store/shellStore";
import { Button } from "../ui/button";
import { isArchivedNote } from "../../utils/noteArchive";
import { NoteComposer } from "./NoteComposer";
import type { NoteComposeDraft } from "./noteCompose";
import { useNoteCompose } from "./useNoteCompose";
import { useNoteArchive } from "./useNoteArchive";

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
  const pendingRouteNoteId = useRef<string | null>(null);

  useEffect(() => {
    const syncNotesRoute = () => {
      const route = parseRoute(window.location.pathname);
      if (route.view !== "notes") return;

      const isEditorRoute = route.itemId !== null;
      setIsMobileEditorOpen(isEditorRoute);
      if (!isEditorRoute) {
        pendingRouteNoteId.current = null;
        setSelectedNote(null);
        return;
      }

      const routedNote = useAppStore.getState().notes.find((note) => note.id === route.itemId);
      if (routedNote) {
        pendingRouteNoteId.current = null;
        setSelectedNote(routedNote);
      } else {
        // Notes may not have loaded yet — retry when the list arrives.
        pendingRouteNoteId.current = route.itemId;
      }
    };

    syncNotesRoute();
    window.addEventListener("popstate", syncNotesRoute);
    // Soft navigations don't fire popstate — subscribe so deep-links like
    // /notes/:id select the note the same way back/forward does.
    const unsubscribeSoft = subscribeSoftNavigation(syncNotesRoute);
    return () => {
      window.removeEventListener("popstate", syncNotesRoute);
      unsubscribeSoft();
    };
  }, [setSelectedNote]);

  // Consume a pending deep-link id once the notes list has loaded.
  useEffect(() => {
    if (!pendingRouteNoteId.current) return;
    const routedNote = notes.find((note) => note.id === pendingRouteNoteId.current);
    if (routedNote) {
      pendingRouteNoteId.current = null;
      setSelectedNote(routedNote);
    }
  }, [notes, setSelectedNote]);

  const navigateToNote = useCallback((noteId?: string) => {
    navigateToView("notes", noteId ? `/notes/${noteId}` : "/notes");
  }, []);

  const onDraftDiscarded = useCallback(() => {
    setFocusRequest({ noteId: null, nonce: ++focusNonce.current });
  }, []);
  const { compose, setCompose, isCreating, startBlank, cancelCompose, leaveCompose, commitCompose } = useNoteCompose({
    confirm, createNote, setSelectedNote, selectedNoteId: selectedNote?.id, setIsMobileEditorOpen, onDiscarded: onDraftDiscarded,
  });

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
        notes={notes}
        selectedNote={selectedNote}
        notesLoading={notesLoading}
        notesSyncError={notesSyncError}
        isCreating={isCreating}
        isMobileEditorOpen={editorOpen}
        listRef={notesListRef}
        focusRequest={focusRequest}
        onCreateNote={() => void startBlank()}
        onSelectNote={handleSelectNote}
        onDeleteNote={handleDeleteNote}
        onArchiveNote={handleArchiveNote}
        onUnarchiveNote={handleUnarchiveNote}
      />

      <section ref={editorRef} tabIndex={-1} className={`min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden bg-bg-base lg:flex ${editorOpen ? "flex" : "hidden"}`} aria-label="Note editor">
        <EditorPane
          compose={compose}
          selectedNote={selectedNote}
          notesSyncError={notesSyncError}
          unavailable={noteUnavailable && isMobileEditorOpen}
          isCreating={isCreating}
          onComposeChange={setCompose}
          onCreate={() => void commitCompose()}
          onCancel={() => void cancelCompose()}
          onBackToList={handleBackToList}
          onUnarchive={handleUnarchiveNote}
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

interface EditorPaneProps {
  readonly compose: NoteComposeDraft | null;
  readonly selectedNote: Note | null;
  readonly notesSyncError: DataSyncError | null;
  readonly unavailable: boolean;
  readonly isCreating: boolean;
  readonly onComposeChange: (draft: NoteComposeDraft) => void;
  readonly onCreate: () => void;
  readonly onCancel: () => void;
  readonly onBackToList: () => void;
  readonly onUnarchive: (noteId: string) => void;
}

function EditorPane({ compose, selectedNote, notesSyncError, unavailable, isCreating, onComposeChange, onCreate, onCancel, onBackToList, onUnarchive }: EditorPaneProps) {
  if (compose) {
    return <NoteComposer draft={compose} isCreating={isCreating} onChange={onComposeChange} onCreate={onCreate} onCancel={onCancel} />;
  }
  if (selectedNote && isArchivedNote(selectedNote)) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div role="status" className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-bg-elevated px-4 py-2 text-small text-text-secondary sm:px-6">
          <span>This note is archived. It stays linked and searchable, but is out of your active notes.</span>
          <Button type="button" size="sm" variant="outline" onClick={() => onUnarchive(selectedNote.id)}>Restore note</Button>
        </div>
        <div className="min-h-0 flex-1">
          <MarkdownEditor key={selectedNote.id} onBackToList={onBackToList} />
        </div>
      </div>
    );
  }
  if (selectedNote) return <MarkdownEditor key={selectedNote.id} onBackToList={onBackToList} />;
  return (
    <>
      <SyncErrorNotice error={notesSyncError} className="m-4 shrink-0 lg:hidden" />
      <EditorPlaceholder onBackToList={onBackToList} unavailable={unavailable} />
    </>
  );
}
