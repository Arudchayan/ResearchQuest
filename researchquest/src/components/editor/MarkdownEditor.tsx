import { useEffect, useCallback, useRef, useState, type ReactNode } from "react";
import type { EditorView } from "@codemirror/view";
import { toast } from "sonner";
import { useAppStore } from "../../store/appStore";
import { CitationPicker } from "./CitationPicker";
import { TopicReturn } from "../topics/TopicReturn";
import { Section } from "../ui/Section";
import { TopicSelector } from "../topics/TopicSelector";
import { NOTE_BODY_MAX_LENGTH } from "../../hooks/useNotes";
import { persistedNoteTitle } from "../../utils/text";
import type { NoteText } from "../../utils/noteDraft";
import type { Note } from "../../types/database";

// Hooks
import { useMarkdownEditor, type DisplaySaveState } from "./hooks/useMarkdownEditor";
import { useFormatting } from "./hooks/useFormatting";
import { useEditorActions } from "./hooks/useEditorActions";
import { useLinkDialog } from "./hooks/useLinkDialog";
import { useNoteDraft } from "./hooks/useNoteDraft";
import { useEditorTools } from "./hooks/useEditorTools";
import { useCitationInsert } from "./hooks/useCitationInsert";
import { useNoteReader } from "./hooks/useNoteReader";
import { useIsNoteWaiting, useNoteClash } from "./hooks/useNoteSave";

// Sub-components
import { EditorHeader } from "./sub-components/EditorHeader";
import { EditorToolbar } from "./sub-components/EditorToolbar";
import { ConflictNotice, DraftNotice } from "./sub-components/EditorNotices";
import { EditorFooter } from "./sub-components/EditorFooter";
import { referenceListChange } from "../../utils/noteReferences";
import type { CitationStyle } from "../../utils/citation";
import { LinkDialog } from "./sub-components/LinkDialog";
import EditorContent from "./sub-components/EditorContent";
import { useEvidenceForm } from "../evidence/useEvidenceForm";
import { EvidenceUses } from "../evidence/EvidenceUses";
import { MenuItem, MenuSeparator } from "../ui/Menu";
import { useUnsavedForm } from "../../lib/unsavedText";
import { LinkedRecords } from "./sub-components/LinkedRecords";
import { jumpToLine } from "./sub-components/SectionLinks";
import { NoteReadView } from "./sub-components/NoteReadView";

interface MarkdownEditorProps {
  readonly onClose?: () => void;
  readonly beside?: boolean;
  /** Put the cursor in the text as soon as there is an editor. */
  readonly cursorInText?: boolean;
  /** How the offline copy stands, when there is one. */
  readonly offline?: ReactNode;
  /** Items about the note itself, for More. */
  readonly menu?: ReactNode;
  /** Shown above the text. */
  readonly notices?: ReactNode;
}

export function MarkdownEditor({ onClose, beside, cursorInText, offline, menu, notices }: MarkdownEditorProps) {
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
    setDebouncedContent,
    viewMode,
    setViewMode,
    saveState,
    setSaveState,
    wordCount,
    readingTime,
    effectiveTheme,
    isZenMode,
    toggleZenMode,
    saveNote: storeNote,
    setPaperLinked,
    createNote,
    userId,
  } = useMarkdownEditor();

  const reader = useNoteReader(editorViewRef, setViewMode);
  const readerActive = reader.active;
  const { applyFormatting, handleCitationSelect } = useFormatting(editorViewRef);
  const { linkDialogOpen, openLinkDialog, closeLinkDialog, handleLinkSubmit, linkTextValue, setLinkTextValue, linkUrlValue, setLinkUrlValue, linkError, linkUrlInputRef } = useLinkDialog(editorViewRef);
  const editorTools = useEditorTools(editorViewRef, setViewMode);
  const handleCitationPicked = useCitationInsert({ editorViewRef, pendingClips, handleCitationSelect, setCitationPickerOpen, setPaperLinked });


  // Dirty-check against the stored note so clean mounts/switches never write.
  const isDirty =
    !!selectedNote &&
    !!userId &&
    (content !== (selectedNote.markdown_body ?? "") ||
      persistedNoteTitle(title, content) !== (selectedNote.title ?? ""));
  const dirtyRef = useRef(false);
  dirtyRef.current = isDirty;
  const baseRef = useRef<NoteText>({ content: selectedNote?.markdown_body ?? "", title: selectedNote?.title ?? "" });
  const clash = useNoteClash(selectedNote?.id);
  const isHeld = clash?.mine.markdown_body === content && clash.mine.title === title;
  const { pendingDraft, restoreDraft, discardDraft, draftToken } = useNoteDraft({ userId, baseRef, isHeld, selectedNote, title, content, isDirty, setContent, setTitle });
  const { handleCopyMarkdown, handleCopyRichText, handleExport, handlePrint, saveNote, resolveConflict } = useEditorActions({ content, title, selectedNote, userId, baseRef, draftToken, saveNote: storeNote, setSaveState, pendingClips, setContent, setTitle, createNote });
  const saveNoteRef = useRef(saveNote);
  saveNoteRef.current = saveNote;

  // A changed draft is pending until an acknowledged write matches it; a
  // failed write stays an error until the next attempt starts.
  const isOverLimit = content.length > NOTE_BODY_MAX_LENGTH;
  const isWaiting = useIsNoteWaiting(selectedNote?.id);
  const displayedSaveState: DisplaySaveState = clash ? "conflict" : isOverLimit ? "too-long" : isWaiting ? "waiting" : saveState === "error" ? "error" : isDirty ? "pending" : saveState;

  useUnsavedForm(isDirty && !clash ? { label: "note", save: async () => { await saveNoteRef.current(); return true; }, autosaves: true } : null);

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

  const removePaperLink = async (paperId: string) => {
    const note = useAppStore.getState().selectedNote;
    if (!note) return;
    // An evidence clip still waiting for its save must not link it again.
    pendingClips.current = pendingClips.current.filter((entry) => entry.noteId !== note.id || entry.paperId !== paperId);
    const removed = await setPaperLinked(note.id, paperId, false);
    if (removed) toast.success("Paper link removed. The note’s text is unchanged.");
  };

  const { ask, form: evidenceForm } = useEvidenceForm();
  const useAsEvidence = () => {
    const view = editorViewRef.current;
    if (!selectedNote) return;
    const quote = view?.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to).trim();
    ask({ source: { kind: "note", id: selectedNote.id }, ...(quote && { quote }) });
  };

  const addReferences = (style: CitationStyle) => {
    const view = editorViewRef.current;
    const linked = selectedNote?.linked_entity_ids ?? [];
    const cited = useAppStore.getState().papers.filter((paper) => linked.includes(paper.id));
    if (!view || cited.length === 0) {
      toast.info("Cite a paper first. The list is made from the papers linked to this note.");
      return;
    }
    view.dispatch({ changes: referenceListChange(view.state.doc.toString(), cited, style), userEvent: "input" });
  };

  // Scoped to the editor: Ctrl/Cmd+S saves immediately instead of the
  // browser's Save Page dialog. Formatting/view shortcuts all use Shift.
  const handleEditorKeyDown = useCallback((event: React.KeyboardEvent) => {
    // React portal key events still bubble through this editor.
    if (readerActive.current) return;
    if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== "s") return;
    event.preventDefault();
    handleSaveNow();
  }, [handleSaveNow, readerActive]);

  const handleGlobalKeyDown = useCallback((event: KeyboardEvent) => {
    if (readerActive.current || !(event.metaKey || event.ctrlKey) || !event.shiftKey || linkDialogOpen) return;
    const target = event.target as HTMLElement | null;
    if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;

    const key = event.key.toLowerCase();
    if (key === "e") { setViewMode("edit"); event.preventDefault(); }
    else if (key === "p") { setViewMode("preview"); event.preventDefault(); }
    else if (key === "s") { setViewMode("split"); event.preventDefault(); }
    else if (key === "f") { toggleZenMode(); event.preventDefault(); }
  }, [linkDialogOpen, toggleZenMode, setViewMode, readerActive]);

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

  const readReceipt = reader.receipt;
  return (
    // Scrolls only when the text would be left with less room than it can be written in.
    <div className="flex h-full min-h-0 flex-col overflow-y-auto bg-bg-surface" onKeyDown={handleEditorKeyDown}>
      <EditorToolbar
        record={title || "Untitled"}
        applyFormatting={applyFormatting}
        handleCopyMarkdown={handleCopyMarkdown}
        handleCopyRichText={handleCopyRichText}
        openLinkDialog={openLinkDialog}
        setCitationPickerOpen={setCitationPickerOpen}
        handleExport={handleExport}
        handlePrint={handlePrint}
        {...editorTools}
        isZenMode={isZenMode}
        toggleZenMode={toggleZenMode}
        viewMode={viewMode}
        setViewMode={setViewMode}
        previewRef={previewRef}
        onJump={(line) => jumpToLine(previewRef.current, editorViewRef.current, line)}
        onAddReferences={addReferences}
        onClose={onClose}
        beside={beside}
        menu={<><MenuItem onSelect={useAsEvidence}>Use as evidence</MenuItem><MenuSeparator />{menu}</>}
        {...(userId && selectedNote.user_id === userId ? { onRead: (opener: HTMLButtonElement) => reader.open({
          ownerId: userId, noteId: selectedNote.id, markdown: editorViewRef.current?.state.doc.toString() ?? content,
          title, dirty: isDirty, opener,
        }) } : {})}
      />
      <EditorHeader title={title} setTitle={setTitle} saveState={displayedSaveState} onSaveNow={handleSaveNow} onEnter={() => editorViewRef.current?.focus()} beside={beside === true} />
      <TopicReturn view="notes" itemId={selectedNote.id} />
      {notices}
      {pendingDraft && <DraftNotice savedAt={pendingDraft.savedAt} onRestore={restoreDraft} onDiscard={discardDraft} />}
      {clash && <ConflictNotice theirs={clash.theirs as Note | null} onResolve={(choice) => void resolveConflict(choice)} />}

      <EditorContent
        noteId={selectedNote.id}
        content={content}
        setContent={setContent}
        debouncedContent={debouncedContent}
        refreshPreview={setDebouncedContent}
        viewMode={viewMode}
        effectiveTheme={effectiveTheme}
        editorViewRef={editorViewRef}
        previewRef={previewRef}
        applyFormatting={applyFormatting}
        openLinkDialog={openLinkDialog}
        setCitationPickerOpen={setCitationPickerOpen}
        setViewMode={setViewMode}
        toggleZenMode={toggleZenMode}
        cursorInText={cursorInText}
      />

      <EditorFooter wordCount={wordCount} readingTime={readingTime} characterCount={content.length}>
        <Section title="Topics">
          <TopicSelector entityId={selectedNote.id} entityType="note" />
        </Section>
        <EvidenceUses source={{ kind: "note", id: selectedNote.id }} ask={ask} />
        <LinkedRecords noteId={selectedNote.id} ids={selectedNote.linked_entity_ids} onRemove={(id) => void removePaperLink(id)} />
        {offline && <p className="text-caption text-text-secondary">Offline: {offline}</p>}
      </EditorFooter>

      {evidenceForm}

      {readReceipt && readReceipt.ownerId === userId && readReceipt.noteId === selectedNote.id && selectedNote.user_id === userId && (
        <NoteReadView receipt={readReceipt}
          onClose={(line) => reader.close(readReceipt, line)}
          onCloseAutoFocus={(event) => reader.restore(event, readReceipt)} />
      )}

      <LinkDialog
        noteId={selectedNote.id}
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
          hasSelection={editorViewRef.current?.state.selection?.main.empty === false}
        />
      )}
    </div>
  );
}
