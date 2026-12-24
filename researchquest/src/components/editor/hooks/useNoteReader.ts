import { useEffect, useRef, useState, type RefObject } from "react";
import type { EditorView } from "@codemirror/view";
import { useAppStore } from "../../../store/appStore";
import type { ViewMode } from "./useMarkdownEditor";
import { jumpToLine } from "../sub-components/SectionLinks";

export interface ReaderIdentity {
  ownerId: string;
  noteId: string;
}

export interface ReadReceipt extends ReaderIdentity {
  markdown: string;
  title: string;
  dirty: boolean;
  opener: HTMLButtonElement;
}

export function readerMatches(state: ReturnType<typeof useAppStore.getState>, receipt: ReaderIdentity) {
  return state.user?.id === receipt.ownerId && state.selectedNote?.id === receipt.noteId
    && state.selectedNote.user_id === receipt.ownerId;
}

const isCurrent = (receipt: ReaderIdentity) => readerMatches(useAppStore.getState(), receipt);
const normalized = (text: string) => text.replace(/\r\n?/g, "\n");

export function useNoteReader(editor: RefObject<EditorView | null>, setViewMode: (mode: ViewMode) => void) {
  const [receipt, setReceipt] = useState<ReadReceipt | null>(null);
  const active = useRef<ReadReceipt | null>(null);
  const closing = useRef<{ receipt: ReadReceipt; line: number | null } | null>(null);
  const frame = useRef(0);

  const unsubscribe = useRef<(() => void) | null>(null);
  useEffect(() => () => {
    unsubscribe.current?.();
    unsubscribe.current = null;
    active.current = null;
    closing.current = null;
    cancelAnimationFrame(frame.current);
  }, []);

  function open(next: ReadReceipt) {
    if (active.current || !isCurrent(next)) return;
    cancelAnimationFrame(frame.current);
    closing.current = null;
    // Watch identity before mounting the reader and keep watching through
    // Radix's asynchronous focus handoff, not just while the dialog is open.
    unsubscribe.current ??= useAppStore.subscribe(state => {
      if (active.current && !readerMatches(state, active.current)) {
        active.current = null;
        setReceipt(null);
      }
      if (closing.current && !readerMatches(state, closing.current.receipt)) {
        closing.current = null;
        cancelAnimationFrame(frame.current);
      }
    });
    active.current = next;
    setReceipt(next);
  }

  function close(expected: ReadReceipt, line: number | null = null) {
    if (active.current !== expected) return;
    active.current = null;
    closing.current = isCurrent(expected) ? { receipt: expected, line } : null;
    if (closing.current && line !== null) setViewMode("edit");
    setReceipt(null);
  }

  function restore(event: Event, expected: ReadReceipt) {
    // Radix must not restore focus to an opener in a different note/account.
    event.preventDefault();
    const request = closing.current;
    if (!request || request.receipt !== expected || active.current || !isCurrent(expected)) return;
    if (request.line === null) {
      closing.current = null;
      if (expected.opener.isConnected) expected.opener.focus({ preventScroll: true });
      return;
    }

    // The editor stays mounted; Preview may have hidden it. Wait until the
    // Edit layout and Radix focus scope have both settled before jumping.
    const line = request.line;
    let tries = 0;
    const attempt = () => {
      if (closing.current !== request || active.current || !isCurrent(expected)) return;
      const focused = document.activeElement;
      if (focused && focused !== document.body && focused !== expected.opener && focused !== document.documentElement) {
        closing.current = null;
        return; // Do not take focus back after the reader has closed.
      }
      const view = editor.current;
      if (view && view.dom.isConnected && view.dom.getClientRects().length > 0) {
        closing.current = null;
        if (view.state.doc.toString() === normalized(expected.markdown)
          && Number.isSafeInteger(line) && line >= 1 && line <= view.state.doc.lines) {
          jumpToLine(null, view, line);
        } else if (expected.opener.isConnected) {
          expected.opener.focus({ preventScroll: true });
        }
        return;
      }
      if (++tries < 12) frame.current = requestAnimationFrame(attempt);
      else {
        closing.current = null;
        if (expected.opener.isConnected) expected.opener.focus({ preventScroll: true });
      }
    };
    frame.current = requestAnimationFrame(attempt);
  }

  return { receipt, active, open, close, restore };
}
