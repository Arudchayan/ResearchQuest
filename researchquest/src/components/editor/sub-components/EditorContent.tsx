import { useMemo, type FormEvent } from "react";
import { toast } from "sonner";
import CodeMirror from "@uiw/react-codemirror";
import { Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { markdown } from "@codemirror/lang-markdown";
import { search } from "@codemirror/search";
import { githubLight, githubDark } from "@uiw/codemirror-theme-github";
import { NoteMarkdown } from "./NoteMarkdown";
import { CodeBlock } from "./CodeBlock";
import { sectionHeadings, useSectionScroll } from "./SectionLinks";
import { taskMarkerChange } from "../../../utils/taskMarker";
import type { Components } from "react-markdown";
import type { ViewMode } from "../hooks/useMarkdownEditor";

interface EditorContentProps {
  noteId: string;
  content: string;
  setContent: (content: string) => void;
  debouncedContent: string;
  /** Brings the preview up to date without waiting for the debounce. */
  refreshPreview: (content: string) => void;
  viewMode: ViewMode;
  effectiveTheme: string;
  editorViewRef: React.MutableRefObject<EditorView | null>;
  previewRef: React.RefObject<HTMLDivElement | null>;
  applyFormatting: (format: "bold" | "italic" | "code" | "list" | "heading") => void;
  openLinkDialog: () => void;
  setCitationPickerOpen: (open: boolean) => void;
  setViewMode: (mode: ViewMode) => void;
  toggleZenMode: () => void;
  cursorInText?: boolean | undefined;
}

export default function EditorContent({
  noteId,
  content,
  setContent,
  debouncedContent,
  refreshPreview,
  viewMode,
  effectiveTheme,
  editorViewRef,
  previewRef,
  applyFormatting,
  openLinkDialog,
  setCitationPickerOpen,
  setViewMode,
  toggleZenMode,
  cursorInText,
}: EditorContentProps) {
  const previewComponents = useMemo<Components>(() => ({
    ...sectionHeadings(noteId),
    pre: CodeBlock,
    // Only the preview's task boxes are live; copy and print keep them disabled.
    input: ({ node: _node, disabled: _disabled, ...props }) => <input {...props} readOnly className="h-5 w-5 cursor-pointer align-middle" />,
  }), [noteId]);
  useSectionScroll(previewRef, editorViewRef, noteId, debouncedContent);

  // A ticked box edits its one marker through the editor, so undo, drafts,
  // autosave and conflict checks all apply as for typing.
  const toggleTask = (event: FormEvent<HTMLDivElement>) => {
    const view = editorViewRef.current;
    const line = (event.target as HTMLElement).closest<HTMLElement>("li[data-line]")?.dataset["line"];
    if (!view || !line) return;
    const current = view.state.doc.toString();
    if (current !== debouncedContent.replace(/\r\n?/g, "\n")) {
      refreshPreview(current);
      toast.info("The preview was behind your text and is now up to date. Toggle the task again.");
      return;
    }
    const change = taskMarkerChange(view.state.doc.line(Number(line)));
    if (!change) return;
    view.dispatch({ changes: change, userEvent: "input" });
    refreshPreview(view.state.doc.toString());
  };
  const extensions = useMemo(
    () => [
      markdown({ completeHTMLTags: false }),
      // Registered up front: the panel would otherwise be appended on first
      // use, and lost on the next render's reconfigure.
      // At the top, clear of the phone's bottom navigation.
      search({ top: true }),
      EditorView.contentAttributes.of({ "aria-label": "Note editor", "aria-describedby": "note-editor-tab" }),
      EditorView.lineWrapping,
      // Ahead of the built-in keys, which would otherwise take Mod-Shift-k
      // (delete line) and Mod-i.
      Prec.high(keymap.of([
        { key: "Mod-b", run: () => { applyFormatting("bold"); return true; } },
        { key: "Mod-i", run: () => { applyFormatting("italic"); return true; } },
        { key: "Mod-Shift-c", run: () => { applyFormatting("code"); return true; } },
        { key: "Mod-Shift-l", run: () => { applyFormatting("list"); return true; } },
        { key: "Mod-Shift-h", run: () => { applyFormatting("heading"); return true; } },
        // Ctrl/⌘+K is reserved for the command palette (which now opens inside
        // editors); Insert Link lives on Ctrl/⌘+Shift+K.
        { key: "Mod-Shift-k", run: () => { openLinkDialog(); return true; } },
        { key: "Mod-Shift-r", run: () => { setCitationPickerOpen(true); return true; } },
        { key: "Mod-Shift-e", run: () => { setViewMode("edit"); return true; } },
        { key: "Mod-Shift-s", run: () => { setViewMode("split"); return true; } },
        { key: "Mod-Shift-p", run: () => { setViewMode("preview"); return true; } },
        { key: "Mod-Shift-f", run: () => { toggleZenMode(); return true; } },
      ])),
    ],
    [applyFormatting, openLinkDialog, setCitationPickerOpen, setViewMode, toggleZenMode],
  );

  return (
    <div className={`flex min-h-[min(12rem,60dvh)] flex-1 overflow-hidden ${viewMode === "split" ? "flex-col lg:flex-row" : "flex-col"}`}>
      <div className={`note-editor flex min-h-0 flex-col ${viewMode === "split" ? "flex-1 lg:basis-3/5" : "w-full flex-1"} ${viewMode === "preview" ? "hidden" : ""}`}>
        <div className="peer min-h-0 flex-1 overflow-auto">
          <CodeMirror
            value={content}
            height="100%"
            theme={effectiveTheme === "dark" ? githubDark : githubLight}
            extensions={extensions}
            onChange={setContent}
            className="h-full font-mono text-small"
            onCreateEditor={(view: EditorView) => {
              editorViewRef.current = view;
              if (cursorInText) view.focus();
            }}
            basicSetup={{
              lineNumbers: false,
              foldGutter: false,
              highlightActiveLine: true,
              bracketMatching: true,
              closeBrackets: true,
              autocompletion: true,
              historyKeymap: true,
            }}
          />
        </div>
        {/* Read out with the editor, and shown while it has focus. */}
        <p id="note-editor-tab" className="gutter sr-only py-1 text-caption text-text-secondary peer-focus-within:not-sr-only">
          Tab indents. To leave the text, press Escape, then Tab.
        </p>
      </div>

      <div className={`${viewMode === "split" ? "min-h-0 flex-1 border-border-subtle max-lg:border-t lg:basis-2/5 lg:border-l" : "min-h-0 w-full flex-1"} ${viewMode === "edit" ? "hidden" : "block"} gutter overflow-auto py-3`}>
        <div ref={previewRef} onChange={toggleTask} className="prose mx-auto max-w-[68ch] wrap-break-word">
          <NoteMarkdown markdown={debouncedContent || "*Nothing written yet.*"} components={previewComponents} />
        </div>
      </div>
    </div>
  );
}
