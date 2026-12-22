import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import DOMPurify from "dompurify";
import { NoteMarkdown } from "./NoteMarkdown";

/**
 * Renders the current Markdown off screen, so copy and print never depend on a
 * visible or up-to-date preview. Synchronous, to keep the click's user
 * activation for the clipboard and pop-ups. Call from event handlers only.
 */
export function renderNoteHtml(markdown: string): { html: string; text: string } {
  const container = document.createElement("div");
  const root = createRoot(container);
  flushSync(() => root.render(<NoteMarkdown markdown={markdown} />));
  const html = DOMPurify.sanitize(container.innerHTML);
  const text = (container.textContent ?? "").trim();
  root.unmount();
  return { html, text };
}
