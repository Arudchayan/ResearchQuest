import { useCallback, useRef } from "react";
import type { RefObject } from "react";
import { toast } from "sonner";
import DOMPurify from "dompurify";
import { NOTE_BODY_MAX_LENGTH } from "../../../hooks/useNotes";
import { useAppStore } from "../../../store/appStore";
import { downloadFile } from "../../../utils/export";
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
}

function clipPaperLinks(noteId: string, note: Note | null, paperIds: string[]) {
  const current = useAppStore.getState().selectedNote;
  const previous = (current?.id === noteId ? current : note)?.linked_entity_ids ?? [];
  const next = [...new Set([...previous, ...paperIds])];
  return next.length > previous.length ? next : undefined;
}

export function useEditorActions({ content, title, previewRef, selectedNote, userId, updateNote, setSaveState, pendingClips }: EditorActionOptions) {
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

  const saveNote = useCallback(async () => {
    if (!selectedNoteId || !userId) return;

    const { content: draftContent, title: draftTitle, selectedNote: note } = draftRef.current;

    if (draftContent.length > NOTE_BODY_MAX_LENGTH) {
      toast.error(`Note content exceeds ${NOTE_BODY_MAX_LENGTH.toLocaleString()} characters`);
      setSaveState("error");
      return;
    }

    const noteId = selectedNoteId;
    setSaveState("saving");
    try {
      // Clip source fragments are link destinations, not note tags.
      const tagMatches = draftContent.replace(/<https?:\/\/[^>\s]+>/g, "").match(/(?<!\\)#(\w+)/g);
      const tags = tagMatches
        ? [...new Set(tagMatches.map((tag) => tag.slice(1)))]
        : [];

      const updates: Partial<Note> = {
        markdown_body: draftContent,
        tags,
        title: persistedNoteTitle(draftTitle, draftContent),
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
      if (useAppStore.getState().selectedNote?.id === noteId) {
        setSaveState(didSave ? "saved" : "error");
      }
    } catch {
      if (useAppStore.getState().selectedNote?.id === noteId) {
        setSaveState("error");
      }
    }
  }, [selectedNoteId, userId, updateNote, setSaveState, pendingClips]);

  return {
    handleCopyMarkdown,
    handleCopyRichText,
    handleExport,
    handlePrint,
    saveNote,
  };
}
