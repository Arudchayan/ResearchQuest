import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "../ui/button";
import type { Paper } from "../../types/database";
import {
  changeReadingQueue, parseReadingQueue, readingQueueRaw, READING_QUEUE_LIMIT, subscribeReadingQueue,
} from "../../lib/readingQueue";

interface ReadingQueueProps {
  ownerId: string;
  papers: readonly Paper[];
  onOpenPaper?: (paper: Paper, opener: HTMLButtonElement) => void;
}

type FocusTarget = { id: string; action: "up" | "down" | "remove" } | { id: null };

const titleOf = (paper: Paper) => paper.title || "Untitled";

/** Separate from the library's filters, virtual grid and metadata sorting. */
export function ReadingQueue({ ownerId, papers, onOpenPaper }: ReadingQueueProps) {
  const subscribe = useCallback((listener: () => void) => subscribeReadingQueue(ownerId, listener), [ownerId]);
  const getSnapshot = useCallback(() => readingQueueRaw(ownerId), [ownerId]);
  const raw = useSyncExternalStore(subscribe, getSnapshot, () => null);
  const ids = useMemo(() => parseReadingQueue(raw), [raw]);
  const [open, setOpen] = useState(false);
  const [chosenId, setChosenId] = useState("");
  const [message, setMessage] = useState("");
  const panelId = useId();
  const chooserId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const chooserRef = useRef<HTMLSelectElement>(null);
  const pendingFocus = useRef<FocusTarget | null>(null);

  // Never expose stale records from another account during an auth transition.
  const byId = useMemo(() => new Map(
    papers.filter(paper => paper.user_id === ownerId).map(paper => [paper.id, paper]),
  ), [papers, ownerId]);
  const available = useMemo(() => {
    if (!open || !ids) return [];
    const queued = new Set(ids);
    return [...byId.values()].filter(paper => !queued.has(paper.id))
      .sort((a, b) => titleOf(a).localeCompare(titleOf(b)) || a.id.localeCompare(b.id));
  }, [open, ids, byId]);
  const chosen = available.find(paper => paper.id === chosenId);
  const atLimit = (ids?.length ?? 0) >= READING_QUEUE_LIMIT;

  // Preserve keyboard focus when a keyed row moves/removes. Do not grab focus
  // after a background storage change or if another control already owns it.
  useLayoutEffect(() => {
    const target = pendingFocus.current;
    pendingFocus.current = null;
    if (!target || document.activeElement !== document.body) return;
    if (target.id === null) {
      chooserRef.current?.focus();
      return;
    }
    const button = Array.from(panelRef.current?.querySelectorAll<HTMLButtonElement>("button[data-queue-id]") ?? [])
      .find(candidate => candidate.dataset.queueId === target.id && candidate.dataset.queueAction === target.action);
    (button ?? chooserRef.current)?.focus();
  }, [raw]);

  const add = () => {
    if (!chosen || atLimit) return;
    if (changeReadingQueue(ownerId, { type: "add", id: chosen.id })) {
      setChosenId("");
      setMessage("Paper added to reading queue.");
    } else setMessage("Reading queue could not be saved on this device.");
  };

  return (
    <section className="shrink-0 border-b border-border-subtle bg-bg-surface px-4 py-2 sm:px-6">
      <Button type="button" variant="outline" size="sm" aria-expanded={open} aria-controls={panelId}
        onClick={() => setOpen(value => !value)}>
        Reading queue{ids ? ` (${ids.length})` : ""}
      </Button>
      <div id={panelId} hidden={!open} ref={panelRef}>
        {open && (
          <div className="mt-3 max-h-[40vh] space-y-3 overflow-y-auto rounded-control border border-border-subtle p-3">
            <p className="text-small text-text-secondary">
              Your order for this profile on this device, not synced. Library sorting does not change it.
            </p>
            {ids === null ? <p role="alert" className="text-small text-destructive">Reading queue storage is unavailable or unreadable. No saved data was changed.</p> : (
              <>
                <div className="flex min-w-0 flex-wrap items-end gap-2">
                  <div className="min-w-0 flex-1">
                    <label htmlFor={chooserId} className="block text-small font-medium">Add a loaded paper</label>
                    <select id={chooserId} ref={chooserRef} value={chosen ? chosenId : ""}
                      onChange={event => setChosenId(event.target.value)}
                      className="mt-1 min-h-11 w-full min-w-0 rounded-control border border-border-moderate bg-bg-base px-2 text-small focus:ring-2 focus:ring-focus">
                      <option value="">Choose paper…</option>
                      {available.map(paper => <option key={paper.id} value={paper.id}>{titleOf(paper)}{paper.authors?.[0] ? ` — ${paper.authors[0]}` : ""}{paper.publication_date ? ` (${paper.publication_date.slice(0,4)})` : ""}</option>)}
                    </select>
                  </div>
                  <Button type="button" size="sm" disabled={!chosen || atLimit} onClick={add}>Add to queue</Button>
                </div>
                {atLimit && <p className="text-small text-text-secondary">Queue limit: {READING_QUEUE_LIMIT} papers. Remove one to add another.</p>}
                {ids.length === 0 ? <p className="text-small text-text-secondary">No papers queued yet.</p> : (
                  <ol aria-label="Reading queue order" className="list-decimal space-y-2 pl-5">
                    {ids.map((id, index) => {
                      const paper = byId.get(id);
                      const title = paper ? titleOf(paper) : "Paper not loaded or unavailable";
                      const move = (direction: -1 | 1, button: HTMLButtonElement) => {
                        if (index + direction < 0 || index + direction >= ids.length) return;
                        if (document.activeElement === button) pendingFocus.current = { id, action: direction < 0 ? "up" : "down" };
                        if (changeReadingQueue(ownerId, { type: "move", id, direction })) setMessage("Reading order saved.");
                        else { pendingFocus.current = null; setMessage("Reading queue could not be saved on this device."); }
                      };
                      return (
                        <li key={id} className="min-w-0 border-t border-border-subtle pt-2">
                          <span className="wrap-break-word text-small font-medium">{title}</span>
                          <div className="mt-1 flex flex-wrap gap-1">
                            {paper && onOpenPaper && <Button type="button" size="sm" variant="ghost"
                              aria-label={`Open queued paper: ${title}`} onClick={event => onOpenPaper(paper, event.currentTarget)}>Open</Button>}
                            <Button type="button" size="sm" variant="ghost" data-queue-id={id} data-queue-action="up"
                              aria-label={`Move ${title}, position ${index + 1}, up`} aria-disabled={index === 0}
                              className={index === 0 ? "opacity-50" : undefined}
                              onClick={event => move(-1, event.currentTarget)}>Up</Button>
                            <Button type="button" size="sm" variant="ghost" data-queue-id={id} data-queue-action="down"
                              aria-label={`Move ${title}, position ${index + 1}, down`} aria-disabled={index === ids.length - 1}
                              className={index === ids.length - 1 ? "opacity-50" : undefined}
                              onClick={event => move(1, event.currentTarget)}>Down</Button>
                            <Button type="button" size="sm" variant="ghost" data-queue-id={id} data-queue-action="remove"
                              aria-label={`Remove ${title}, position ${index + 1}, from queue`}
                              onClick={event => {
                                const nextId = ids[index + 1] ?? ids[index - 1];
                                if (document.activeElement === event.currentTarget) pendingFocus.current = nextId ? { id: nextId, action: "remove" } : { id: null };
                                if (changeReadingQueue(ownerId, { type: "remove", ids: [id] })) setMessage("Paper removed from queue.");
                                else { pendingFocus.current = null; setMessage("Reading queue could not be saved on this device."); }
                              }}>Remove</Button>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </>
            )}
            <p role="status" className="text-small text-text-secondary">{message}</p>
          </div>
        )}
      </div>
    </section>
  );
}
