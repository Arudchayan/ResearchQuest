import { useCallback, useEffect, useRef, type RefObject } from "react";
import type { EditorView } from "@codemirror/view";
import { toast } from "sonner";
import { NOTE_BODY_MAX_LENGTH } from "../../../hooks/useNotes";
import { useAppStore } from "../../../store/appStore";
import type { Note, Paper } from "../../../types/database";
import { clusterLinks, formatCitationCluster, planClusterEdit } from "../../../utils/citationCluster";

interface PickerReceipt {
  readonly ownerId: string;
  readonly noteId: string;
  readonly view: EditorView | null;
  readonly doc: EditorView["state"]["doc"] | undefined;
  readonly from: number;
  readonly to: number;
}
const matches = (state: ReturnType<typeof useAppStore.getState>, receipt: PickerReceipt) =>
  state.user?.id === receipt.ownerId && state.selectedNote?.id === receipt.noteId &&
  state.selectedNote.user_id === receipt.ownerId;

/** Capture the insertion point before the picker takes focus. A cluster is
 * confirmed once, against the original note, owner, editor and document.
 */
export function useCitationClusterInsert(
  editor: RefObject<EditorView | null>,
  setVisible: (open: boolean) => void,
  updateNote: (id: string, updates: Partial<Note>) => Promise<boolean>,
) {
  const active = useRef<PickerReceipt | null>(null);
  const unsubscribe = useRef<(() => void) | null>(null);
  const committing = useRef(false);
  const close = useCallback(() => {
    active.current = null;
    unsubscribe.current?.();
    unsubscribe.current = null;
    setVisible(false);
  }, [setVisible]);
  useEffect(() => () => {
    active.current = null;
    unsubscribe.current?.();
    unsubscribe.current = null;
  }, []);

  const setOpen = useCallback((open: boolean) => {
    if (!open) { close(); return; }
    if (active.current || committing.current) return;
    const state = useAppStore.getState();
    const ownerId = state.user?.id;
    const note = state.selectedNote;
    if (!ownerId || !note || note.user_id !== ownerId) return;
    const view = editor.current;
    const range = view?.state.selection.main;
    const receipt = { ownerId, noteId: note.id, view, doc: view?.state.doc,
      from: range?.from ?? 0, to: range?.to ?? 0 };
    active.current = receipt;
    // Retire the receipt even on an A → B → A switch before React renders.
    unsubscribe.current = useAppStore.subscribe(next => {
      if (!matches(next, receipt)) close();
    });
    setVisible(true);
  }, [editor, setVisible, close]);

  const insertCluster = useCallback((papers: readonly Paper[], replaceSelection = false): boolean => {
    const receipt = active.current;
    const state = useAppStore.getState();
    if (!receipt || committing.current || !matches(state, receipt)) return false;
    const view = receipt.view;
    if (!view || editor.current !== view || view.state.doc !== receipt.doc) {
      toast.error("The note changed or the editor is unavailable. Reopen the citation picker.");
      return false;
    }
    const ids = [...new Set(papers.map(paper => paper.id).filter(Boolean))];
    const current = ids.map(id => state.papers.find(paper => paper.id === id && paper.user_id === receipt.ownerId));
    if (!ids.length || papers.some(paper => !paper.id) || current.some(paper => !paper)) {
      toast.error("One or more selected papers are no longer in your library.");
      return false;
    }
    const confirmed = current.filter((paper): paper is Paper => !!paper);
    const body = view.state.doc.toString();
    const citation = formatCitationCluster(confirmed);
    const edit = planClusterEdit(body, receipt.from, receipt.to, citation, replaceSelection, NOTE_BODY_MAX_LENGTH);
    if (!edit) {
      toast.error("The citation cannot fit in this note. Your selection is unchanged.");
      return false;
    }
    committing.current = true;
    try {
      view.dispatch({ changes: edit, selection: { anchor: edit.from + edit.insert.length }, scrollIntoView: true });
      const latest = useAppStore.getState();
      const expected = body.slice(0, edit.from) + edit.insert + body.slice(edit.to);
      // A filtered dispatch or a retired editor cannot create paper links.
      if (active.current !== receipt || !matches(latest, receipt) || editor.current !== view ||
        view.state.doc.toString() !== expected) return false;
      const previous = latest.selectedNote?.linked_entity_ids ?? [];
      const links = clusterLinks(previous, confirmed);
      // Like single-paper insertion, link only confirmed papers, keeping
      // existing associations. One owner-scoped CRUD call, never one per paper.
      if (links.length > previous.length) void updateNote(receipt.noteId, { linked_entity_ids: links });
      return true;
    } catch {
      toast.error("Could not insert the citation cluster.");
      return false;
    } finally {
      committing.current = false;
      const current = active.current === receipt && matches(useAppStore.getState(), receipt);
      close();
      if (current && editor.current === view) view.focus();
    }
  }, [editor, updateNote, close]);
  return { setOpen, insertCluster };
}
