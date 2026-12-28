import { useEffect, useRef, useState } from "react";

import type { Idea } from "../../types/database";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { StatusLabel } from "../ui/StatusLabel";
import { isReviewDue } from "./ideaResearch";

/** A year being typed passes through 0002, 0020 and 0202. */
const isWhole = (date: string) => date === "" || date >= "1900";

/** When the idea should be looked at again. Saved once the date is whole and the typing stops. */
export function ReviewDate({ idea, onChange }: { idea: Idea; onChange: (date: string | null) => Promise<boolean> }) {
  const saved = idea.next_review_date ?? "";
  // Null while the field shows the saved date, so changes made elsewhere come through.
  const [draft, setDraft] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const commit = async (date: string) => {
    if (date === saved || (await onChange(date || null))) setDraft(null);
  };
  const latest = useRef(commit);
  latest.current = commit;
  useEffect(() => {
    if (draft === null || !isWhole(draft)) return;
    const timer = window.setTimeout(() => void latest.current(draft), 800);
    return () => window.clearTimeout(timer);
  }, [draft]);

  const due = isReviewDue(idea);
  return (
    <div className="-mt-1 mb-1 flex flex-wrap items-center gap-2">
      <Input
        ref={input}
        type="date"
        aria-label="Next review date"
        value={draft ?? saved}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => { if (draft !== null) void (isWhole(draft) ? commit(draft) : setDraft(null)); }}
        className="w-40 max-w-full"
      />
      {due && <StatusLabel tone="warning">Due</StatusLabel>}
      {saved && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            // The button goes with the date.
            input.current?.focus();
            void commit("");
          }}
        >
          {due ? "Mark reviewed" : "Clear"}<span className="sr-only">{due ? "" : " review date"}</span>
        </Button>
      )}
    </div>
  );
}
