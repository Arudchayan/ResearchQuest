import { useId, useLayoutEffect, useRef, useState, type ComponentPropsWithoutRef, type MouseEvent } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import type { Components } from "react-markdown";
import { NoteMarkdown } from "./NoteMarkdown";
import { Button } from "../../ui/button";
import { Select } from "../../ui/input";
import { HEADING_ID_PREFIX } from "../../../utils/headingAnchors";
import type { ReadReceipt } from "../hooks/useNoteReader";

type HeadingProps = ComponentPropsWithoutRef<"h2"> & { readonly node?: unknown };

function readerHeading(Tag: "h1" | "h2" | "h3" | "h4" | "h5" | "h6") {
  return function Heading({ node: _node, id, ...props }: HeadingProps) {
    // The mounted editor preview already owns the original Markdown anchors.
    return <Tag {...props} id={id ? `note-reader-${id}` : undefined} tabIndex={id ? -1 : undefined} />;
  };
}

const READ_COMPONENTS: Components = {
  h1: readerHeading("h1"), h2: readerHeading("h2"), h3: readerHeading("h3"),
  h4: readerHeading("h4"), h5: readerHeading("h5"), h6: readerHeading("h6"),
  input: ({ node: _node, ...props }) => <input {...props} disabled readOnly />,
};

interface ReaderSection { id: string; title: string; line: number; }

export function readSections(root: HTMLElement | null): ReaderSection[] {
  return Array.from(root?.querySelectorAll<HTMLElement>(":is(h1,h2,h3,h4,h5,h6)[data-line]") ?? []).flatMap(heading => {
    const line = Number(heading.dataset["line"]);
    if (!heading.id || !Number.isSafeInteger(line) || line < 1) return [];
    return [{ id: heading.id, title: heading.getAttribute("aria-label") || heading.textContent?.trim() || "Untitled section", line }];
  });
}

interface NoteReadViewProps {
  receipt: ReadReceipt;
  onClose: (line?: number) => void;
  onCloseAutoFocus: (event: Event) => void;
}

export function NoteReadView({ receipt, onClose, onCloseAutoFocus }: NoteReadViewProps) {
  // Radix mounts Portal content after the reader's first layout effect.
  // Track the attached body so the outline runs again on that commit.
  const [body, setBody] = useState<HTMLDivElement | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const selectId = useId();
  const [sections, setSections] = useState<ReaderSection[]>([]);
  const [sectionId, setSectionId] = useState("");
  useLayoutEffect(() => {
    // Use rendered Markdown, not a regex over raw source. Fenced examples
    // aren't headings, and duplicate heading labels have distinct anchors.
    setSections(readSections(body));
  }, [body, receipt.markdown]);
  const selected = sections.find(section => section.id === sectionId);

  function navigate(id: string) {
    setSectionId(id);
    if (!id) { body?.scrollTo({ top: 0 }); return; }
    const heading = Array.from(body?.querySelectorAll<HTMLElement>("[data-line]") ?? []).find(element => element.id === id);
    heading?.scrollIntoView({ block: "start" });
    return heading;
  }

  function followFragment(event: MouseEvent<HTMLDivElement>) {
    const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
    const href = anchor?.getAttribute("href");
    if (!href?.startsWith("#")) return;
    // Never navigate the document hash: the covered preview owns the original IDs.
    event.preventDefault();
    let fragment: string;
    try { fragment = decodeURIComponent(href.slice(1)); } catch { return; }
    if (!fragment) return;
    const id = fragment.startsWith("note-reader-") ? fragment : `note-reader-${fragment}`;
    // Prefer exact IDs, then support the bare slugs copied by the editor's section links.
    const section = sections.find(section => section.id === id)
      ?? sections.find(section => section.id === `note-reader-${HEADING_ID_PREFIX}${fragment}`);
    if (section) navigate(section.id)?.focus({ preventScroll: true });
  }

  return (
    <Dialog.Root open onOpenChange={open => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-modal-stacked bg-overlay" />
        <Dialog.Content
          className="fixed inset-2 z-modal-stacked mx-auto flex max-w-4xl flex-col overflow-hidden rounded-surface border border-border-moderate bg-bg-surface shadow-lg sm:inset-6"
          onOpenAutoFocus={event => { event.preventDefault(); closeRef.current?.focus(); }}
          onCloseAutoFocus={onCloseAutoFocus}
        >
          <div className="shrink-0 border-b border-border-subtle p-3 sm:px-6">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <Dialog.Title className="wrap-break-word font-serif text-record font-semibold">Read note: {receipt.title || "Untitled note"}</Dialog.Title>
                <Dialog.Description className="text-caption text-text-secondary">
                  Read-only view of the editor text.{receipt.dirty ? " Includes changes that were unsaved when opened." : ""}
                </Dialog.Description>
              </div>
              <Button ref={closeRef} type="button" variant="outline" onClick={() => onClose()}>Close reader</Button>
            </div>
            <div className="mt-3 flex flex-wrap items-end gap-2">
              <div className="min-w-0 flex-1">
                <label htmlFor={selectId} className="block text-caption text-text-secondary">Jump to section</label>
                <Select id={selectId} className="w-full" value={sectionId} onChange={event => navigate(event.target.value)}>
                  <option value="">Beginning</option>
                  {sections.map(section => <option key={section.id} value={section.id}>{section.title} (line {section.line})</option>)}
                </Select>
              </div>
              <Button type="button" variant="outline" onClick={() => onClose(selected?.line ?? 1)}>Edit at section</Button>
            </div>
            {sections.length === 0 && <p className="mt-1 text-caption text-text-tertiary">No headings in this note.</p>}
          </div>
          <div ref={setBody} onClick={followFragment} aria-label="Note reading content" role="region" tabIndex={0} className="gutter min-h-0 flex-1 overflow-auto overscroll-contain py-6 focus-visible:-outline-offset-2">
            <article className="prose mx-auto max-w-[68ch] wrap-break-word">
              <NoteMarkdown markdown={receipt.markdown || "*This note is empty.*"} components={READ_COMPONENTS} />
            </article>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
