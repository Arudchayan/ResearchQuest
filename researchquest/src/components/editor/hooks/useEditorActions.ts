import { useCallback } from "react";
import type { RefObject } from "react";
import { toast } from "sonner";
import { downloadFile } from "../../../utils/export";
import type { Note } from "../../../types/database";
import type { SaveState } from "./useMarkdownEditor";
import { useNoteSave } from "./useNoteSave";
import { renderNoteHtml } from "../sub-components/renderNoteHtml";

/** Static print page: no note text is ever concatenated into it, and no script (CSP). */
const PRINT_SHELL = `<!DOCTYPE html>
<html>
  <head>
    <title></title>
    <style>
      body { font-family: sans-serif; line-height: 1.6; color: #333; max-width: 800px; margin: 0 auto; padding: 2rem; }
      h1, h2, h3 { margin-top: 24px; margin-bottom: 16px; font-weight: 600; }
      h1 { font-size: 2em; border-bottom: 1px solid #eaecef; }
      pre { padding: 16px; background-color: #f6f8fa; border-radius: 3px; white-space: pre-wrap; }
      table { border-collapse: collapse; }
      th, td { border: 1px solid #d0d7de; padding: 4px 8px; }
      img { max-width: 100%; }
      @media print { body { padding: 0; margin: 1cm; } }
    </style>
  </head>
  <body>
    <h1 id="print-title"></h1>
    <div id="print-content" class="markdown-body"></div>
  </body>
</html>`;

interface EditorActionOptions {
  readonly content: string;
  readonly title: string;
  readonly selectedNote: Note | null;
  readonly userId: string | undefined;
  readonly draftToken?: RefObject<string | null>;
  readonly updateNote: (noteId: string, updates: Partial<Note>) => Promise<boolean>;
  readonly pendingClips: RefObject<Array<{ noteId: string; paperId: string; clip: string }>>;
  readonly setSaveState: (saveState: SaveState) => void;
  readonly setContent: (content: string) => void;
  readonly setTitle: (title: string) => void;
  readonly createNote: (input: Partial<Note>) => Promise<Note | null>;
}

export function useEditorActions({ content, title, selectedNote, userId, draftToken, updateNote, setSaveState, pendingClips, setContent, setTitle, createNote }: EditorActionOptions) {
  const handleCopyMarkdown = useCallback(() => {
    if (!content) return;
    navigator.clipboard.writeText(content).then(() => {
      toast.success("Markdown copied to clipboard");
    }).catch(() => {
      toast.error("Failed to copy Markdown");
    });
  }, [content]);

  const handleCopyRichText = useCallback(() => {
    if (!content) return;
    const { html, text } = renderNoteHtml(content);
    const copyPlainText = () => {
      navigator.clipboard.writeText(text).then(() => {
        toast.success("Plain text copied (Rich text not supported by browser)");
      }).catch(() => {
        toast.error("Failed to copy text");
      });
    };

    try {
      const clipboardItem = new ClipboardItem({
        "text/html": new Blob([html], { type: "text/html" }),
        "text/plain": new Blob([text], { type: "text/plain" }),
      });
      navigator.clipboard.write([clipboardItem]).then(() => {
        toast.success("Rich text copied to clipboard");
      }).catch(copyPlainText);
    } catch {
      copyPlainText();
    }
  }, [content]);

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
    const printWindow = window.open("", "_blank");
    if (!printWindow) {
      toast.error("Your browser blocked the print window. Allow pop-ups and try again.", {
        action: { label: "Export Markdown", onClick: handleExport },
      });
      return;
    }

    const printTitle = title || "Untitled Note";
    const doc = printWindow.document;
    doc.write(PRINT_SHELL);
    doc.title = printTitle;
    const heading = doc.getElementById("print-title");
    const body = doc.getElementById("print-content");
    if (heading) heading.textContent = printTitle;
    if (body) body.innerHTML = renderNoteHtml(content).html;
    printWindow.addEventListener("afterprint", () => printWindow.close());
    // Load fires once the document is closed and its images have arrived.
    printWindow.addEventListener("load", () => {
      printWindow.focus();
      printWindow.print();
    }, { once: true });
    doc.close();
  }, [content, title, handleExport]);

  const { saveNote, conflict, resolveConflict } = useNoteSave({ content, title, selectedNote, userId, draftToken, updateNote, setSaveState, pendingClips, setContent, setTitle, createNote });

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
