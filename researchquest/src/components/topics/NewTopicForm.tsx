import { useState } from "react";
import { Button } from "../ui/button";
import { useUnsavedForm } from "../../lib/unsavedText";
import { SimilarTopicHint } from "./SimilarTopicHint";
import { findSimilarTopic } from "./topicContext";
import { TOPIC_KIND_LABELS, TOPIC_KINDS, type TopicKind } from "../../store/topicKindStore";
import type { TopicWithCounts } from "../../types/database";

const field =
  "min-h-11 rounded-control border border-border-moderate bg-bg-surface px-3 py-2 text-small text-text-primary placeholder:text-text-tertiary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-not-allowed disabled:opacity-60 md:min-h-0";

interface NewTopicFormProps {
  /** Closing the form keeps what was typed. */
  open: boolean;
  topics: TopicWithCounts[];
  onOpenExisting: (topic: TopicWithCounts) => void;
  /** Calls `release` once the topic is stored, before opening it. */
  onCreate: (input: { name: string; description?: string; kind: TopicKind }, release: () => void) => Promise<boolean>;
}

export function NewTopicForm({ open, topics, onCreate, onOpenExisting }: NewTopicFormProps) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [kind, setKind] = useState<TopicKind>("research");
  const [submitting, setSubmitting] = useState(false);

  const similar = findSimilarTopic(topics, name);

  const submit = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (!name.trim() || submitting) return;
    setSubmitting(true);
    try {
      const objective = description.trim();
      if (await onCreate({ name: name.trim(), kind, ...(objective ? { description: objective } : {}) }, release)) {
        setName("");
        setDescription("");
        setKind("research");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const release = useUnsavedForm(name.trim() || description.trim() ? { label: `new topic “${name.trim() || "Untitled"}”`, save: submit } : null);

  if (!open) return null;
  return (
    <form onSubmit={submit} className="flex min-w-0 flex-wrap gap-2" aria-busy={submitting}>
      <input
        type="text"
        value={name}
        onChange={(event) => setName(event.target.value)}
        placeholder="Topic name..."
        aria-label="Topic name"
        className={`min-w-0 flex-1 ${field}`}
        autoFocus
        disabled={submitting}
      />
      <select
        aria-label="Topic kind"
        value={kind}
        onChange={(event) => setKind(event.target.value as TopicKind)}
        className={field}
      >
        {TOPIC_KINDS.map((option) => (
          <option key={option} value={option}>{TOPIC_KIND_LABELS[option]}</option>
        ))}
      </select>
      <textarea
        value={description}
        onChange={(event) => setDescription(event.target.value)}
        rows={3}
        maxLength={500}
        placeholder="Objective or description (optional)"
        aria-label="Topic description"
        className={`w-full ${field}`}
        disabled={submitting}
      />
      <Button type="submit" variant="default" size="sm" disabled={!name.trim() || submitting} className="shrink-0">
        {submitting ? "Adding…" : similar ? "Create anyway" : "Add"}
      </Button>
      {similar && !submitting && (
        <SimilarTopicHint name={similar.name} action="Open" onUse={() => onOpenExisting(similar)} />
      )}
    </form>
  );
}
