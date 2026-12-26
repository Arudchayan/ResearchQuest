import { useState } from "react";
import type { Paper } from "../../types/database";
import { parseReadingPosition, positionPercent } from "../../utils/paperFields";
import { Input } from "../ui/input";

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

  const percent = saved.includes(" of ") ? positionPercent(saved) : null;
  return (
    <form
      className="flex min-w-0 flex-wrap items-center gap-2 text-text-secondary"
      onSubmit={(event) => {
        event.preventDefault();
        void commit();
      }}
    >
      <Input
        aria-label="Reading position"
        value={draft ?? saved}
        maxLength={24}
        placeholder="14 of 32"
        aria-invalid={invalid}
        aria-describedby={invalid ? "paper-position-error" : undefined}
        className="w-24"
        onChange={(event) => {
          setDraft(event.target.value);
          setInvalid(false);
        }}
        onBlur={() => void commit()}
      />
      {percent !== null && draft === null && <span>{percent}%</span>}
      {invalid && (
        <span id="paper-position-error" role="alert" className="basis-full text-destructive">
          Enter a page, such as 14 of 32, or a percentage.
        </span>
      )}
    </form>
  );
}
