import { useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";

import { useAppStore } from "../../../store/appStore";
import { Button } from "../../ui/button";
import { Section } from "../../ui/Section";

interface LinkedRecordsProps {
  readonly noteId: string;
  readonly ids?: readonly string[] | undefined;
  readonly onRemove: (id: string) => void;
}

const link = "min-w-0 truncate text-primary-500 underline-offset-2 hover:underline";

/**
 * What the note uses or is used by: the paper links stored on it
 * (`linked_entity_ids`), which exist apart from whatever the text says, and the
 * ideas and topics that hold it. Removing a paper link never edits the text.
 */
export function LinkedRecords({ noteId, ids = [], onRemove }: LinkedRecordsProps) {
  const { papers, ideas, topics } = useAppStore(
    useShallow((state) => ({ papers: state.papers, ideas: state.ideas, topics: state.topics })),
  );
  const listRef = useRef<HTMLDivElement>(null);
  const [removed, setRemoved] = useState(false);
  const linkedIdeas = (ideas ?? []).filter((idea) => ids.includes(idea.id) || idea.linked_note_ids?.includes(noteId));
  const linkedTopics = (topics ?? []).filter((topic) => ids.includes(topic.id));
  const elsewhere = new Set([...linkedIdeas, ...linkedTopics].map((record) => record.id));
  const linkedPapers = ids.flatMap<{ id: string; title: string | null }>((id) => {
    const paper = papers.find((entry) => entry.id === id);
    if (paper) return [{ id, title: paper.title }];
    return elsewhere.has(id) ? [] : [{ id, title: null }];
  });
  if (linkedPapers.length === 0 && elsewhere.size === 0 && !removed) return null;

  return (
    <Section title="Linked">
      <div ref={listRef} tabIndex={-1} className="outline-hidden">
        {(linkedPapers.length > 0 || removed) && (
          <ul aria-label="Linked papers">
            {linkedPapers.map(({ id, title }) => (
              <li key={id} className="flex min-h-8 items-center gap-2">
                {title ? <a href={`/papers/${id}`} className={link}>{title}</a> : <span>Paper not loaded or deleted</span>}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="ml-auto"
                  aria-label={`Remove link to ${title ?? "unloaded paper"}`}
                  onClick={() => {
                    setRemoved(true);
                    listRef.current?.focus();
                    onRemove(id);
                  }}
                >
                  Remove link
                </Button>
              </li>
            ))}
          </ul>
        )}
        {linkedPapers.length > 0 && <p className="text-caption text-text-secondary">Removing a link leaves the note’s text as it is, including any citation written in it.</p>}
        {elsewhere.size > 0 && (
          <ul aria-label="Linked ideas and topics" className="mt-2">
            {linkedIdeas.map((idea) => <li key={idea.id} className="flex min-h-6 gap-2"><span className="text-text-secondary">Idea</span><a href={`/ideas/${idea.id}`} className={link}>{idea.title}</a></li>)}
            {linkedTopics.map((topic) => <li key={topic.id} className="flex min-h-6 gap-2"><span className="text-text-secondary">Topic</span><a href={`/topics/${topic.id}`} className={link}>{topic.name}</a></li>)}
          </ul>
        )}
        {/* PLACE: evidence — "Used as evidence in" (usesOf(ideas, noteId) from lib/ideaEvidence) goes here. */}
      </div>
    </Section>
  );
}
