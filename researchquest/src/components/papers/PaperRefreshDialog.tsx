import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { RefreshCw, X } from "lucide-react";
import { Button } from "../ui/button";
import type { Paper, PaperNotice } from "../../types/database";
import { PaperNotices } from "./PaperNotices";
import type { PaperRefreshChange } from "../../utils/paperRefresh";

interface PaperRefreshDialogProps {
  paper: Paper;
  changes: PaperRefreshChange[];
  notices?: PaperNotice[] | undefined;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onApply: (patch: Partial<Paper>) => Promise<boolean>;
  onCloseAutoFocus?: (event: Event) => void;
}

/**
 * Field-by-field diff between a saved paper and a fresh DOI lookup. Fill-ins
 * for blank fields start checked; replacing an existing value is opt-in, so
 * nothing curated is overwritten unless the researcher ticks it.
 */
export function PaperRefreshDialog({
  paper,
  changes,
  notices,
  isOpen,
  onOpenChange,
  onApply,
  onCloseAutoFocus,
}: PaperRefreshDialogProps) {
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(changes.filter((c) => c.defaultSelected).map((c) => c.field)),
  );
  const [applying, setApplying] = useState(false);

  const toggle = (field: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(field)) next.delete(field);
      else next.add(field);
      return next;
    });

  const apply = async () => {
    const patch = Object.assign(
      {},
      ...changes.filter((c) => selected.has(c.field)).map((c) => c.patch),
    ) as Partial<Paper>;
    setApplying(true);
    try {
      if (await onApply(patch)) onOpenChange(false);
    } finally {
      setApplying(false);
    }
  };

  return (
    <Dialog.Root open={isOpen} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/50 backdrop-blur-xs z-50 animate-fade-in" />
        <Dialog.Content
          className="fixed left-[50%] top-[50%] max-h-[85vh] w-[90vw] max-w-[640px] translate-x-[-50%] translate-y-[-50%] rounded-xl bg-bg-surface shadow-lg focus:outline-hidden z-50 animate-slide-in border border-border-moderate flex flex-col overflow-hidden"
          aria-describedby="paper-refresh-description"
          onCloseAutoFocus={onCloseAutoFocus}
        >
          <div className="flex items-center justify-between p-6 pb-2">
            <Dialog.Title className="font-serif text-lg font-semibold text-text-primary">
              Refresh from DOI
            </Dialog.Title>
            <Dialog.Close className="icon-btn" aria-label="Close dialog">
              <X className="h-4 w-4 text-text-tertiary" aria-hidden="true" />
            </Dialog.Close>
          </div>
          <p id="paper-refresh-description" className="px-6 text-small text-text-secondary">
            {changes.length === 0
              ? `"${paper.title}" already matches what the provider reports.`
              : "Tick the fields to update. Your current values stay unless you tick a replacement."}
          </p>
          <div className="px-6 pt-3 empty:hidden">
            <PaperNotices notices={notices} />
          </div>
          <ul className="min-h-0 flex-1 space-y-3 overflow-y-auto p-6">
            {changes.map((change) => {
              const id = `paper-refresh-${change.field}`;
              return (
                <li key={change.field} className="rounded-control border border-border-subtle p-3">
                  <label htmlFor={id} className="flex items-start gap-3">
                    <input
                      id={id}
                      type="checkbox"
                      className="mt-1"
                      checked={selected.has(change.field)}
                      onChange={() => toggle(change.field)}
                    />
                    <span className="min-w-0 flex-1 text-small">
                      <span className="block font-medium text-text-primary">{change.label}</span>
                      <span className="block break-words text-text-tertiary">
                        Current: {change.current || "(empty)"}
                      </span>
                      <span className="block break-words text-text-secondary">
                        Provider: {change.incoming}
                      </span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
          <div className="flex justify-end gap-2 border-t border-border-subtle p-4">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {changes.length === 0 ? "Close" : "Cancel"}
            </Button>
            {changes.length > 0 && (
              <Button type="button" onClick={() => void apply()} disabled={selected.size === 0 || applying}>
                <RefreshCw aria-hidden="true" />
                Apply selected
              </Button>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
