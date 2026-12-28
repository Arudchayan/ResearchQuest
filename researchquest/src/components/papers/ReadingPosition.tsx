import { useState } from "react";
import type { Paper } from "../../types/database";
import { useUnsavedForm } from "../../lib/unsavedText";
import { parseReadingPosition } from "../../utils/paperFields";

/** Where the reader is, saved on leaving the field. Never changes the status. */
export function ReadingPosition({
  paper,
  onUpdate,
}: {
  paper: Paper;
  onUpdate: (paperId: string, updates: Partial<Paper>) => Promise<boolean>;
}) {
  const saved = paper.reading_position ?? "";
  // Null while the field shows the saved value, so outside changes come through.
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);

  const commit = async () => {
    if (draft === null) return;
    const position = parseReadingPosition(draft);
    setInvalid(position === undefined);
    if (position === undefined) return;
    if ((position ?? "") === saved || (await onUpdate(paper.id, { reading_position: position }))) {
      setDraft(null);
    }
  };

  useUnsavedForm(draft !== null && draft !== saved ? { label: `reading position “${draft}”`, save: commit } : null);

  return (
    <form
      className="flex flex-wrap items-center gap-2 text-small text-text-secondary"
      onSubmit={(event) => {
        event.preventDefault();
        void commit();
      }}
    >
      <label htmlFor="paper-position">Position</label>
      <input
        id="paper-position"
        type="text"
        value={draft ?? saved}
        maxLength={24}
        placeholder="14 of 32 or 45%"
        aria-invalid={invalid}
        aria-describedby={invalid ? "paper-position-error" : undefined}
        className="w-36 rounded-control border border-border-moderate bg-bg-base px-3 py-2 text-text-primary focus:outline-hidden focus:ring-2 focus:ring-focus"
        onChange={(event) => {
          setDraft(event.target.value);
          setInvalid(false);
        }}
        onBlur={() => void commit()}
      />
      {invalid && (
        <span id="paper-position-error" role="alert" className="text-destructive">
          Enter a page, such as 14 of 32, or a percentage.
        </span>
      )}
    </form>
  );
}
