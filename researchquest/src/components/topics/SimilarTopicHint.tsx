interface SimilarTopicHintProps {
  name: string;
  /** What choosing the existing topic does; omit when there is nothing to do. */
  action?: string | undefined;
  onUse: () => void;
}

/** Non-blocking notice that the name being typed matches a topic already there. */
export function SimilarTopicHint({ name, action, onUse }: SimilarTopicHintProps) {
  return (
    <p role="status" className="w-full text-caption text-text-secondary">
      A similar topic already exists:{" "}
      {action ? (
        <button type="button" onClick={onUse} className="rounded-sm underline focus-visible:outline-2 focus-visible:outline-focus">
          {action} “{name}”
        </button>
      ) : (
        `“${name}” (already linked here)`
      )}
    </p>
  );
}
