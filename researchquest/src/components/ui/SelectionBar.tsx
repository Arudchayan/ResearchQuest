import type { ReactNode } from "react";

import { Button } from "./button";

export interface SelectionBarProps {
  /** Names the region: "Selected papers". */
  label: string;
  /** Every picked record, including any the search or filters hide. */
  selected: readonly { id: string }[];
  /** The records the list currently shows. */
  shown: readonly { id: string }[];
  busy: boolean;
  onSelect: (ids: ReadonlySet<string>) => void;
  /** What can be done to them, on the same line. */
  children: ReactNode;
  /** How the last action went, below. */
  report?: ReactNode;
}

/** The last row of a list's column while records are being picked, so nothing is covered. */
export function SelectionBar({ label, selected, shown, busy, onSelect, children, report }: SelectionBarProps) {
  const selectedIds = new Set(selected.map(({ id }) => id));
  const shownIds = new Set(shown.map(({ id }) => id));
  const hidden = selected.filter(({ id }) => !shownIds.has(id)).length;
  return (
    <div role="region" aria-label={label} className="gutter shrink-0 border-t border-border-moderate bg-bg-elevated py-2">
      <div className="flex flex-wrap items-center gap-2">
        <p role="status" className="mr-auto font-semibold">
          {selected.length} selected{hidden > 0 && <span className="font-normal text-text-secondary"> ({hidden} hidden by search or filters)</span>}
        </p>
        <Button type="button" variant="ghost" disabled={busy || shown.every(({ id }) => selectedIds.has(id))} onClick={() => onSelect(new Set([...selectedIds, ...shownIds]))}>
          Select all {shown.length} shown
        </Button>
        <Button type="button" variant="ghost" disabled={busy || selected.length === 0} onClick={() => onSelect(new Set())}>Clear selection</Button>
        {children}
      </div>
      {report}
    </div>
  );
}
