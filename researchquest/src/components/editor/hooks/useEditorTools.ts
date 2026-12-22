import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { flushSync } from "react-dom";
import type { EditorView } from "@codemirror/view";
import { openSearchPanel } from "@codemirror/search";
import { codeBlockChange } from "../../../utils/codeBlockInsert";
import type { ViewMode } from "./useMarkdownEditor";

/** Toolbar commands that act inside the editor, bringing it up from preview-only first. */
export function useEditorTools(editorViewRef: MutableRefObject<EditorView | null>, setViewMode: Dispatch<SetStateAction<ViewMode>>) {
  const showEditor = useCallback(() => {
    flushSync(() => setViewMode((mode) => (mode === "preview" ? "edit" : mode)));
  }, [setViewMode]);

  const handleFind = useCallback(() => {
    const view = editorViewRef.current;
    if (!view) return;
    showEditor();
    openSearchPanel(view);
  }, [editorViewRef, showEditor]);

  const insertCodeBlock = useCallback((language: string) => {
    const view = editorViewRef.current;
    if (!view) return;
    showEditor();
    const { from, to } = view.state.selection.main;
    view.dispatch({ ...codeBlockChange(view.state.doc.toString(), from, to, language), scrollIntoView: true });
    view.focus();
  }, [editorViewRef, showEditor]);

  return { handleFind, insertCodeBlock };
}
