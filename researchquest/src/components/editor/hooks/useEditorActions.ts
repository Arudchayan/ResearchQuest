import { useCallback, useRef, useState } from "react";
import type { RefObject } from "react";
import { toast } from "sonner";
import DOMPurify from "dompurify";
import { NOTE_BODY_MAX_LENGTH } from "../../../hooks/useNotes";
import { useAppStore } from "../../../store/appStore";
import { clearNoteDraft } from "../../../utils/noteDraft";
import { downloadFile } from "../../../utils/export";
import { extractNoteTags } from "../../../utils/noteTags";
import { persistedNoteTitle } from "../../../utils/text";
import type { Note } from "../../../types/database";
import type { SaveState } from "./useMarkdownEditor";

interface EditorActionOptions {
  readonly content: string;
  readonly title: string;
  readonly previewRef: RefObject<HTMLDivElement | null>;
  readonly selectedNote: Note | null;
  readonly userId: string | undefined;
  readonly updateNote: (noteId: string, updates: Partial<Note>) => Promise<boolean>;
  readonly pendingClips: RefObject<Array<{ noteId: string; paperId: string; clip: string }>>;
  readonly setSaveState: (saveState: SaveState) => void;
  readonly setContent: (content: string) => void;
  readonly setTitle: (title: string) => void;
  readonly createNote: (input: Partial<Note>) => Promise<Note | null>;
}

/** The persisted note as another tab or device left it. */
export interface RemoteNote {
  readonly markdown_body: string;
  readonly title: string;
}

export type ConflictChoice = "remote" | "local" | "copy";

function clipPaperLinks(noteId: string, note: Note | null, paperIds: string[]) {
  const current = useAppStore.getState().selectedNote;
  const previous = (current?.id === noteId ? current : note)?.linked_entity_ids ?? [];
  const next = [...new Set([...previous, ...paperIds])];
  return next.length > previous.length ? next : undefined;
}

export function useEditorActions({ content, title, previewRef, selectedNote, userId, updateNote, setSaveState, pendingClips, setContent, setTitle, createNote }: EditorActionOptions) {
  const selectedNoteId = selectedNote?.id;
  const draftRef = useRef({ content, title, selectedNote });
  draftRef.current = { content, title, selectedNote };
  const handleCopyMarkdown = useCallback(() => {
    if (!content) return;
    navigator.clipboard.writeText(content).then(() => {
      toast.success("Markdown copied to clipboard");
    }).catch(() => {
      toast.error("Failed to copy Markdown");
    });
  }, [content]);

  const handleCopyRichText = useCallback(() => {
    const previewElement = previewRef.current;
    if (!previewElement) {
      toast.error("Preview must be visible to copy rich text");
      return;
    }

    const html = DOMPurify.sanitize(previewElement.innerHTML);
    const text = previewElement.innerText;

    try {
      const clipboardItem = new ClipboardItem({
        "text/html": new Blob([html], { type: "text/html" }),
        "text/plain": new Blob([text], { type: "text/plain" }),
      });
      navigator.clipboard.write([clipboardItem]).then(() => {
        toast.success("Rich text copied to clipboard");
      }).catch(() => {
        toast.error("Failed to copy rich text");
      });
    } catch (err) {
      navigator.clipboard.writeText(text).then(() => {
        toast.success("Plain text copied (Rich text not supported by browser)");
      }).catch(() => {
        toast.error("Failed to copy text");
      });
    }
  }, [previewRef]);

  const handleExport = useCallback(() => {
    if (!content) return;

    const exportTitle = title.trim() || "Untitled Note";
    const safeTitle = exportTitle
      .replace(/[^a-z0-9\s-_]/gi, "")
      .replace(/\s+/g, "_");
    const filename = `${safeTitle || "note"}.md`;

    downloadFile(content, filename, "text/markdown;charset=utf-8");
  }, [content, title]);

  const handlePrint = useCallback(() => {
    const previewElement = previewRef.current;
    if (!previewElement) return;

    const printWindow = window.open("", "_blank");
    if (!printWindow) {
      alert("Please allow popups to print.");
      return;
    }

    const htmlContent = DOMPurify.sanitize(previewElement.innerHTML);
    const rawTitle = title || "Untitled Note";
    const documentTitle = rawTitle
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>${documentTitle}</title>
          <style>
            body { font-family: sans-serif; line-height: 1.6; color: #333; max-width: 800px; margin: 0 auto; padding: 2rem; }
            h1, h2, h3 { margin-top: 24px; margin-bottom: 16px; font-weight: 600; }
            h1 { font-size: 2em; border-bottom: 1px solid #eaecef; }
            pre { padding: 16px; background-color: #f6f8fa; border-radius: 3px; }
            @media print { body { padding: 0; margin: 1cm; } }
          </style>
        </head>
        <body>
          <h1 id="print-title">${documentTitle}</h1>
          <div id="print-content" class="markdown-body">${htmlContent}</div>
          <script>window.onload = function() { window.print(); window.close(); };</script>
        </body>
      </html>
    `);
    printWindow.document.title = rawTitle;
    printWindow.document.close();
  }, [title, previewRef]);

  // The persisted text this draft started from. A stored text that is neither
  // this nor the last text written means another tab or device saved (#1000).
  const baseRef = useRef({ content: selectedNote?.markdown_body ?? "", title: selectedNote?.title ?? "" });
  const [conflict, setConflictState] = useState<RemoteNote | null>(null);
  const conflictRef = useRef<RemoteNote | null>(null);
  const setConflict = useCallback((remote: RemoteNote | null) => {
    conflictRef.current = remote;
    setConflictState(remote);
  }, []);
  // Writes run one at a time so a late acknowledgment can never mark an
  // older revision as the newest (#999).
  const sentRef = useRef<{ content: string; title: string } | null>(null);
  const inFlight = useRef(false);
  const queued = useRef(false);

  const saveOnce = useCallback(async (): Promise<boolean> => {
    if (!selectedNoteId || !userId) return false;
    const noteId = selectedNoteId;
    const isCurrent = () => useAppStore.getState().selectedNote?.id === noteId;

    if (draftRef.current.content.length > NOTE_BODY_MAX_LENGTH) {
      toast.error(`Note content exceeds ${NOTE_BODY_MAX_LENGTH.toLocaleString()} characters`);
      setSaveState("error");
      return false;
    }

    setSaveState("saving");
    try {
      const { content: draftContent, title: draftTitle, selectedNote: note } = draftRef.current;
      const title = persistedNoteTitle(draftTitle, draftContent);
      // The stored note follows realtime/list sync. It matches what this editor
      // started from or last wrote unless another tab or device saved since.
      const stored = useAppStore.getState().notes.find((entry) => entry.id === noteId);
      const remote = stored ? { markdown_body: stored.markdown_body ?? "", title: stored.title ?? "" } : null;
      const known = [baseRef.current, sentRef.current];
      if (remote && !known.some((entry) => entry?.content === remote.markdown_body && entry.title === remote.title)
        && !(remote.markdown_body === draftContent && remote.title === title)) {
        setConflict(remote);
        if (isCurrent()) setSaveState("error");
        return false;
      }
      sentRef.current = { content: draftContent, title };

      // Clip source fragments, code and URL fragments are not note tags.
      const updates: Partial<Note> = {
        markdown_body: draftContent,
        tags: extractNoteTags(draftContent),
        title,
      };

      // Persist the clip and its paper relation in one note update. A failed
      // save leaves both pending; undoing an unsaved clip adds no relation.
      const clips = pendingClips.current.filter(entry => entry.noteId === noteId && draftContent.includes(entry.clip));
      if (clips.length) {
        const linked = clipPaperLinks(noteId, note, clips.map(entry => entry.paperId));
        if (linked) updates.linked_entity_ids = linked;
      }
      const didSave = await updateNote(noteId, updates);
      if (didSave && clips.length) {
        pendingClips.current = pendingClips.current.filter(entry => !clips.includes(entry));
      }
      if (didSave) baseRef.current = { content: draftContent, title };
      // Saved only when no newer text was typed while this write was pending.
      const latest = draftRef.current;
      const isLatest = latest.content === draftContent && persistedNoteTitle(latest.title, latest.content) === title;
      if (didSave && isLatest) clearNoteDraft(userId, noteId);
      if (isCurrent() && (!didSave || isLatest)) setSaveState(didSave ? "saved" : "error");
      return didSave;
    } catch {
      if (isCurrent()) setSaveState("error");
      return false;
    }
  }, [selectedNoteId, userId, updateNote, setSaveState, pendingClips, setConflict]);

  const saveNote = useCallback(async () => {
    if (!selectedNoteId || !userId || conflictRef.current) return;
    if (inFlight.current) {
      queued.current = true;
      return;
    }
    inFlight.current = true;
    try {
      let ok: boolean;
      do {
        queued.current = false;
        ok = await saveOnce();
      } while (ok && queued.current && !conflictRef.current);
    } finally {
      inFlight.current = false;
    }
  }, [selectedNoteId, userId, saveOnce]);

  const resolveConflict = useCallback(async (choice: ConflictChoice) => {
    const remote = conflictRef.current;
    if (!remote || !selectedNoteId || !userId) return;
    const { content: localContent, title: localTitle } = draftRef.current;
    if (choice === "copy") {
      const copy = await createNote({ title: `${persistedNoteTitle(localTitle, localContent) || "Untitled"} (conflict copy)`.slice(0, 255), markdown_body: localContent });
      if (!copy) return;
    }
    baseRef.current = { content: remote.markdown_body, title: remote.title };
    setConflict(null);
    if (choice === "local") {
      void saveNote();
      return;
    }
    const store = useAppStore.getState();
    const merged = (note: Note): Note => ({ ...note, markdown_body: remote.markdown_body, title: remote.title });
    store.setNotes(store.notes.map((note) => (note.id === selectedNoteId ? merged(note) : note)));
    if (store.selectedNote?.id === selectedNoteId) store.setSelectedNote(merged(store.selectedNote));
    setContent(remote.markdown_body);
    setTitle(remote.title);
    clearNoteDraft(userId, selectedNoteId);
    setSaveState("saved");
  }, [selectedNoteId, userId, createNote, saveNote, setContent, setTitle, setSaveState, setConflict]);

  return {
    handleCopyMarkdown,
    handleCopyRichText,
    handleExport,
    handlePrint,
    saveNote,
    conflict,
    resolveConflict,
  };
}
