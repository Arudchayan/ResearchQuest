import { useState } from "react";

import type { Paper, PaperNotice } from "../../types/database";
import type { PaperRefreshChange } from "../../utils/paperRefresh";
import { Button } from "../ui/button";
import { Dialog, DialogActions, DialogContent } from "../ui/Dialog";
import { Checkbox } from "../ui/input";
import { PaperNotices } from "./PaperNotices";

/**
 * A saved paper beside a fresh DOI lookup, field by field. Blank fields start
 * ticked; replacing a value is opt-in, so nothing curated is overwritten
 * unless the researcher asks for it.
 */
export function PaperRefreshDialog({ paper, changes, notices, onClose, onApply }: {
  paper: Paper;
  changes: PaperRefreshChange[];
  notices?: PaperNotice[] | undefined;
  onClose: () => void;
  /** Resolves to true when the review is done with. */
  onApply: (patch: Partial<Paper>) => Promise<boolean>;
}) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(
    () => new Set(changes.filter((change) => change.defaultSelected).map((change) => change.field)),
  );
  const [applying, setApplying] = useState(false);

  const toggle = (field: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (!next.delete(field)) next.add(field);
      return next;
    });

  const apply = async () => {
    const patch: Partial<Paper> = Object.assign({}, ...changes.filter((change) => selected.has(change.field)).map((change) => change.patch));
    setApplying(true);
    try {
      if (await onApply(patch)) onClose();
    } finally {
      setApplying(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent
        size="md"
        title="Refresh from DOI"
        description={changes.length === 0
          ? `“${paper.title}” already matches the published record.`
          : "Tick the fields to update. Anything you leave unticked stays as it is."}
      >
        <PaperNotices notices={notices} />
        <ul>
          {changes.map((change) => (
            <li key={change.field} className="border-b border-border-subtle py-2">
              <Checkbox checked={selected.has(change.field)} onChange={() => toggle(change.field)} className="w-full items-start py-1">
                <span className="min-w-0 flex-1 wrap-break-word">
                  <span className="block font-semibold">{change.label}</span>
                  <span className="block text-text-secondary">Now: {change.current || "blank"}</span>
                  <span className="block">Published: {change.incoming}</span>
                </span>
              </Checkbox>
            </li>
          ))}
        </ul>
        <DialogActions>
          <Button type="button" variant="outline" onClick={onClose}>{changes.length === 0 ? "Close" : "Cancel"}</Button>
          {changes.length > 0 && (
            <Button type="button" onClick={() => void apply()} disabled={selected.size === 0 || applying}>Apply selected</Button>
          )}
        </DialogActions>
      </DialogContent>
    </Dialog>
  );
}
