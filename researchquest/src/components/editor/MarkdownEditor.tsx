import { useEffect, useCallback, useRef, useState } from "react";
import type { EditorView } from "@codemirror/view";
import { CitationPicker } from "./CitationPicker";
import { TopicSelector } from "../topics/TopicSelector";
import { NOTE_BODY_MAX_LENGTH } from "../../hooks/useNotes";
import { persistedNoteTitle } from "../../utils/text";
import { clearNoteDraft, readNoteDraft, writeNoteDraft, type NoteDraft } from "../../utils/noteDraft";
import { appendUniqueId } from "../../utils/collections";
import { useAppStore } from "../../store/appStore";
import type { Paper } from "../../types/database";

// Hooks
import { useMarkdownEditor, type DisplaySaveState } from "./hooks/useMarkdownEditor";
import { useFormatting } from "./hooks/useFormatting";
import { useEditorActions } from "./hooks/useEditorActions";
import { useLinkDialog } from "./hooks/useLinkDialog";

// Sub-components
import { EditorHeader } from "./sub-components/EditorHeader";
import { EditorToolbar } from "./sub-components/EditorToolbar";
import { ConflictNotice, DraftNotice } from "./sub-components/EditorNotices";
import { EditorFooter } from "./sub-components/EditorFooter";
import { LinkDialog } from "./sub-components/LinkDialog";
import EditorContent from "./sub-components/EditorContent";

interface MarkdownEditorProps {
  readonly onBackToList?: () => void;
}

export function MarkdownEditor({ onBackToList }: MarkdownEditorProps) {
  const editorViewRef = useRef<EditorView | null>(null);
  const pendingClips = useRef<Array<{ noteId: string; paperId: string; clip: string }>>([]);
  const previewRef = useRef<HTMLDivElement>(null);
  const [citationPickerOpen, setCitationPickerOpen] = useState(false);

  const {
    selectedNote,
    content,
    setContent,
    title,
    setTitle,
    debouncedContent,
    viewMode,
    setViewMode,
    saveState,
    setSaveState,
    wordCount,
    readingTime,
    effectiveTheme,
    isZenMode,
    toggleZenMode,
    updateNote,
    createNote,
    userId,
  } = useMarkdownEditor();

  const { applyFormatting, handleCitationSelect } = useFormatting(editorViewRef);
  const { linkDialogOpen, openLinkDialog, closeLinkDialog, handleLinkSubmit, linkTextValue, setLinkTextValue, linkUrlValue, setLinkUrlValue, linkError, linkUrlInputRef } = useLinkDialog(editorViewRef);
  const { handleCopyMarkdown, handleCopyRichText, handleExport, handlePrint, saveNote, conflict, resolveConflict } = useEditorActions({ content, title, previewRef, selectedNote, userId, updateNote, setSaveState, pendingClips, setContent, setTitle, createNote });

  const handleCitationPicked = useCallback(
    (citation: string, paper: Paper, append?: boolean) => {
      const note = useAppStore.getState().selectedNote;
      if (append) {
        const end = editorViewRef.current?.state.doc.length;
        if (!note || end === undefined || end + (end ? 2 : 0) + citation.length + 1 > NOTE_BODY_MAX_LENGTH) {
          return false;
        }
        pendingClips.current.push({ noteId: note.id, paperId: paper.id, clip: citation });
        handleCitationSelect(citation, setCitationPickerOpen, true);
        return true;
      }
      handleCitationSelect(citation, setCitationPickerOpen);
      if (!note) return;
      const { next, changed } = appendUniqueId(note.linked_entity_ids, paper.id);
      if (!changed) return;
      void updateNote(note.id, { linked_entity_ids: next });
    },
    [handleCitationSelect, updateNote],
  );

  const saveNoteRef = useRef(saveNote);
  saveNoteRef.current = saveNote;

  // Dirty-check against the stored note so clean mounts/switches never write.
  const isDirty =
    !!selectedNote &&
    !!userId &&
    (content !== (selectedNote.markdown_body ?? "") ||
      persistedNoteTitle(title, content) !== (selectedNote.title ?? ""));
  const dirtyRef = useRef(false);
  dirtyRef.current = isDirty;
  // A changed draft is pending until an acknowledged write matches it; a
  // failed write stays an error until the next attempt starts.
  const isOverLimit = content.length > NOTE_BODY_MAX_LENGTH;
  const displayedSaveState: DisplaySaveState = conflict ? "conflict" : isOverLimit ? "too-long" : saveState === "error" ? "error" : isDirty ? "pending" : saveState;

  // A draft left by a closed tab or failed write is offered back, never
  // applied silently. It is keyed by user and note, so another account on this
  // browser never sees it.
  const [pendingDraft, setPendingDraft] = useState<NoteDraft | null>(() => {
    if (!selectedNote || !userId) return null;
    const draft = readNoteDraft(userId, selectedNote.id);
    if (draft && draft.content === (selectedNote.markdown_body ?? "") && persistedNoteTitle(draft.title, draft.content) === (selectedNote.title ?? "")) {
      clearNoteDraft(userId, selectedNote.id);
      return null;
    }
    return draft;
  });
  const draftNoteId = selectedNote?.id;
  useEffect(() => {
    if (!draftNoteId || !userId || pendingDraft || !isDirty) return;
    writeNoteDraft(userId, draftNoteId, { title, content });
  }, [content, title, isDirty, draftNoteId, userId, pendingDraft]);
  const restoreDraft = useCallback(() => {
    if (!pendingDraft) return;
    setContent(pendingDraft.content);
    setTitle(pendingDraft.title);
    setPendingDraft(null);
  }, [pendingDraft, setContent, setTitle]);
  const discardDraft = useCallback(() => {
    if (userId && draftNoteId) clearNoteDraft(userId, draftNoteId);
    setPendingDraft(null);
  }, [userId, draftNoteId]);

  // Auto-save on a note-id key, not selectedNote object identity. Skips clean
  // drafts; the unmount flush below covers in-app note switches (the view
  // remounts this component per note id via key).
  useEffect(() => {
    // An over-limit draft is kept in the editor; the footer explains the cap
    // and autosave resumes once the body is short enough.
    if (!selectedNote?.id || !userId || !dirtyRef.current || content.length > NOTE_BODY_MAX_LENGTH) return;
    // Re-check at fire time: Save now may already have written this revision.
    const timer = setTimeout(() => { if (dirtyRef.current) void saveNoteRef.current(); }, 1000);
    return () => clearTimeout(timer);
  }, [content, title, selectedNote?.id, userId]);

  useEffect(() => {
    const flushIfDirty = () => {
      if (dirtyRef.current) void saveNoteRef.current();
    };
    // Best-effort only: browsers do not await async writes during unload, so
    // tab-close loss is still possible. In-app navigation is covered by the
    // unmount flush below, which always runs.
    window.addEventListener("beforeunload", flushIfDirty);
    return () => {
      window.removeEventListener("beforeunload", flushIfDirty);
      flushIfDirty();
    };
  }, []);

  const handleSaveNow = useCallback(() => {
    if (dirtyRef.current) void saveNoteRef.current();
  }, []);

  // Scoped to the editor: Ctrl/Cmd+S saves immediately instead of the
  // browser's Save Page dialog. Formatting/view shortcuts all use Shift.
  const handleEditorKeyDown = useCallback((event: React.KeyboardEvent) => {
    if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== "s") return;
    event.preventDefault();
    handleSaveNow();
  }, [handleSaveNow]);

  const handleGlobalKeyDown = useCallback((event: KeyboardEvent) => {
    if (!(event.metaKey || event.ctrlKey) || !event.shiftKey || linkDialogOpen) return;
    const target = event.target as HTMLElement | null;
    if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;

    const key = event.key.toLowerCase();
    if (key === "e") { setViewMode("edit"); event.preventDefault(); }
    else if (key === "p") { setViewMode("preview"); event.preventDefault(); }
    else if (key === "s") { setViewMode("split"); event.preventDefault(); }
    else if (key === "f") { toggleZenMode(); event.preventDefault(); }
  }, [linkDialogOpen, toggleZenMode, setViewMode]);

  useEffect(() => {
    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [handleGlobalKeyDown]);

  if (!selectedNote) {
    return (
      <div className="h-screen-dynamic flex items-center justify-center bg-bg-base">
        <div className="text-center text-text-tertiary">
          <p className="text-body">Select a note or create a new one to start editing</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-bg-base" onKeyDown={handleEditorKeyDown}>
       <EditorHeader title={title} setTitle={setTitle} saveState={displayedSaveState} onSaveNow={handleSaveNow} {...(onBackToList ? { onBackToList } : {})} />
      {pendingDraft && <DraftNotice onRestore={restoreDraft} onDiscard={discardDraft} />}
      {conflict && <ConflictNotice onResolve={(choice) => void resolveConflict(choice)} />}

      <EditorToolbar
        applyFormatting={applyFormatting}
        handleCopyMarkdown={handleCopyMarkdown}
        handleCopyRichText={handleCopyRichText}
        openLinkDialog={openLinkDialog}
        setCitationPickerOpen={setCitationPickerOpen}
        handleExport={handleExport}
        handlePrint={handlePrint}
        isZenMode={isZenMode}
        toggleZenMode={toggleZenMode}
        viewMode={viewMode}
        setViewMode={setViewMode}
      />

       <div className="border-b border-border-subtle bg-bg-surface px-4 py-3 sm:px-6 sm:py-4">
        <TopicSelector entityId={selectedNote.id} entityType="note" />
      </div>

       <EditorContent
          content={content}
          setContent={setContent}
          debouncedContent={debouncedContent}
          viewMode={viewMode}
          effectiveTheme={effectiveTheme}
          editorViewRef={editorViewRef}
          previewRef={previewRef}
          applyFormatting={applyFormatting}
          openLinkDialog={openLinkDialog}
          setCitationPickerOpen={setCitationPickerOpen}
          setViewMode={setViewMode}
          toggleZenMode={toggleZenMode}
       />

      <EditorFooter wordCount={wordCount} readingTime={readingTime} characterCount={content.length} />

      <LinkDialog
        isOpen={linkDialogOpen}
        onClose={closeLinkDialog}
        onSubmit={handleLinkSubmit}
        linkText={linkTextValue}
        setLinkText={setLinkTextValue}
        linkUrl={linkUrlValue}
        setLinkUrl={setLinkUrlValue}
        error={linkError}
        inputRef={linkUrlInputRef}
      />

      {citationPickerOpen && (
        <CitationPicker
          open={citationPickerOpen}
          onOpenChange={setCitationPickerOpen}
          onSelect={handleCitationPicked}
        />
      )}
    </div>
  );
}
