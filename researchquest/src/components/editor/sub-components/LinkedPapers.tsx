import { useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useAppStore } from "../../../store/appStore";

interface LinkedPapersProps {
  readonly ids?: readonly string[] | undefined;
  readonly onRemove: (id: string) => void;
}

/**
 * The paper associations stored on the note (`linked_entity_ids`), which exist
 * apart from whatever the text says. Removing one never edits the text.
 */
export function LinkedPapers({ ids = [], onRemove }: LinkedPapersProps) {
  const { papers, ideas, topics } = useAppStore(
    useShallow((state) => ({ papers: state.papers, ideas: state.ideas, topics: state.topics })),
  );
  const summaryRef = useRef<HTMLElement>(null);
  const [removed, setRemoved] = useState(false);
  const rows = ids.flatMap<{ id: string; title: string | null }>((id) => {
    const paper = papers.find((entry) => entry.id === id);
    if (paper) return [{ id, title: paper.title }];
    return ideas.some((entry) => entry.id === id) || topics.some((entry) => entry.id === id) ? [] : [{ id, title: null }];
  });
  if (rows.length === 0 && !removed) return null;

  return (
    <details className="mt-2 text-small text-text-secondary">
      <summary ref={summaryRef} className="cursor-pointer py-1">Linked papers ({rows.length})</summary>
      <p className="text-caption text-text-tertiary">Removing a link leaves the note’s text as it is, including any citation written in it.</p>
      <ul className="max-h-40 overflow-y-auto">
        {rows.map(({ id, title }) => (
          <li key={id} className="flex items-center justify-between gap-2">
            {title ? <a href={`/papers/${id}`} className="min-w-0 truncate underline">{title}</a> : <span>Paper not loaded or deleted</span>}
            <button
              type="button"
              aria-label={`Remove link to ${title ?? "unloaded paper"}`}
              onClick={() => {
                setRemoved(true);
                summaryRef.current?.focus();
                onRemove(id);
              }}
              className="min-h-11 shrink-0 rounded-control px-2 underline focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus md:min-h-0"
            >
              Remove link
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}
