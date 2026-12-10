import * as Dialog from "@radix-ui/react-dialog";
import { useRef, useState, type RefObject } from "react";
import { Button } from "../ui/button";
import type { Note, Paper, TopicWithCounts } from "../../types/database";
import { downloadFile } from "../../utils/export";
import { buildTopicBrief, topicBriefNoteTitle } from "../../utils/topicBrief";

interface Props {
  topic: TopicWithCounts;
  notes: readonly Note[];
  papers: readonly Paper[];
  loading: boolean;
  hasError: boolean;
  open: boolean;
  onClose: () => void;
  returnFocus: RefObject<HTMLButtonElement | null>;
}

export function TopicBriefDialog({ topic, notes, papers, loading, hasError, open, onClose, returnFocus }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [noteIds, setNoteIds] = useState<ReadonlySet<string>>(() => new Set());
  const [paperIds, setPaperIds] = useState<ReadonlySet<string>>(() => new Set());
  const [includeNoteBodies, setIncludeNoteBodies] = useState(false);
  const [downloadFailed, setDownloadFailed] = useState(false);
  const ready = !loading && !hasError;
  const markdown = ready && open
    ? buildTopicBrief(topic, notes, papers, { noteIds, paperIds, includeNoteBodies })
    : "";

  function toggle(set: ReadonlySet<string>, id: string, checked: boolean) {
    const next = new Set(set);
    if (checked) next.add(id);
    else next.delete(id);
    return next;
  }

  function close() {
    setNoteIds(new Set());
    setPaperIds(new Set());
    setIncludeNoteBodies(false);
    setDownloadFailed(false);
    onClose();
  }

  return (
    <Dialog.Root open={open} onOpenChange={(next) => { if (!next) close(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-modal-stacked bg-overlay" />
        <Dialog.Content
          className="fixed left-1/2 top-1/2 z-modal-stacked flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col rounded-surface border border-border-moderate bg-bg-surface shadow-lg"
          onOpenAutoFocus={(event) => {
            if (!heading.current) return;
            event.preventDefault();
            heading.current.focus();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            returnFocus.current?.focus();
          }}
        >
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 sm:p-6">
            <div>
              <Dialog.Title ref={heading} tabIndex={-1} className="text-lg font-semibold text-text-primary">
                Export topic brief
              </Dialog.Title>
              <Dialog.Description className="text-small text-text-secondary">
                Choose what to include in a local Markdown download for {topic.name}.
              </Dialog.Description>
            </div>
            {loading && <p role="status">Loading linked notes and papers…</p>}
            {hasError && !loading && (
              <p role="alert">Could not load linked notes or papers. Close this dialog and refresh Connected work before exporting.</p>
            )}
            {ready && (
              <>
                <fieldset className="space-y-2">
                  <legend className="font-semibold">Linked notes</legend>
                  {notes.length === 0 && <p className="text-small text-text-secondary">No notes linked.</p>}
                  {notes.map((note) => (
                    <label key={note.id} className="flex min-h-10 items-center gap-2 break-words">
                      <input type="checkbox" checked={noteIds.has(note.id)}
                        onChange={(event) => setNoteIds(toggle(noteIds, note.id, event.target.checked))} />
                      <span className="[overflow-wrap:anywhere]">{topicBriefNoteTitle(note)}</span>
                    </label>
                  ))}
                  {notes.length > 0 && (
                    <label className="flex min-h-10 items-center gap-2">
                      <input type="checkbox" checked={includeNoteBodies}
                        onChange={(event) => setIncludeNoteBodies(event.target.checked)} />
                      Include bodies of selected notes
                    </label>
                  )}
                </fieldset>
                <fieldset className="space-y-2">
                  <legend className="font-semibold">Linked papers</legend>
                  {papers.length === 0 && <p className="text-small text-text-secondary">No papers linked.</p>}
                  {papers.map((paper) => (
                    <label key={paper.id} className="flex min-h-10 items-center gap-2 break-words">
                      <input type="checkbox" checked={paperIds.has(paper.id)}
                        onChange={(event) => setPaperIds(toggle(paperIds, paper.id, event.target.checked))} />
                      <span className="[overflow-wrap:anywhere]">{paper.title}</span>
                    </label>
                  ))}
                </fieldset>
                <section aria-label="Markdown preview">
                  <h3 className="font-semibold">Markdown preview</h3>
                  <pre className="mt-2 whitespace-pre-wrap rounded-control border border-border-subtle bg-bg-elevated p-3 text-small [overflow-wrap:anywhere]">{markdown}</pre>
                </section>
              </>
            )}
            {downloadFailed && <p role="alert">Download failed. Please try again.</p>}
          </div>
          <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-border-subtle p-4">
            <Dialog.Close asChild><Button variant="outline">Cancel</Button></Dialog.Close>
            <Button type="button" disabled={!markdown} onClick={() => {
              if (!markdown) return;
              const slug = topic.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
              try {
                downloadFile(markdown, `topic-brief-${slug || "topic"}.md`, "markdown");
                close();
              } catch {
                setDownloadFailed(true);
              }
            }}>
              Download Markdown
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
