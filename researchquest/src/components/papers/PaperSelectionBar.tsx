import { useState } from "react";
import { toast } from "sonner";
import { CollectionExportMenu, type PaperExportFormat, type PaperExportScope } from "../ui/CollectionExportMenu";
import { Button } from "../ui/button";
import type { PaperUpdateOptions } from "../../hooks/usePapers";
import type { CitationStyle } from "../../utils/citation";
import type { Paper, ReadingStatus } from "../../types/database";
import { logger } from "../../utils/logger";

interface PaperSelectionBarProps {
  /** Every picked paper, including any the search or filters hide. */
  selected: Paper[];
  /** The papers the list currently shows. */
  shown: Paper[];
  onSelectionChange: (ids: ReadonlySet<string>) => void;
  onExport: (format: PaperExportFormat, scope: PaperExportScope, style: CitationStyle) => void;
  onUpdate: (id: string, updates: Partial<Paper>, options?: PaperUpdateOptions) => Promise<boolean>;
}

type Outcome = "changed" | "unchanged" | "failed";
interface Report {
  status: ReadingStatus;
  results: { id: string; title: string; outcome: Outcome }[];
}

/** Writes in flight at once, so a large selection is not one burst. */
const BATCH = 5;

export function PaperSelectionBar({
  selected,
  shown,
  onSelectionChange,
  onExport,
  onUpdate,
}: PaperSelectionBarProps) {
  const [status, setStatus] = useState<ReadingStatus | "">("");
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);

  const shownIds = new Set(shown.map((paper) => paper.id));
  const selectedIds = new Set(selected.map((paper) => paper.id));
  const hidden = selected.filter((paper) => !shownIds.has(paper.id)).length;
  const failed = report?.results.filter((result) => result.outcome === "failed") ?? [];
  const tally = (outcome: Outcome) =>
    report?.results.filter((result) => result.outcome === outcome).length ?? 0;

  const change = async (to: ReadingStatus, targets: Paper[]) => {
    setBusy(true);
    const outcomes = new Map<string, Outcome>();
    for (let i = 0; i < targets.length; i += BATCH) {
      await Promise.all(targets.slice(i, i + BATCH).map(async (paper) => {
        // Already there: nothing to write, and nothing to award.
        if (paper.status === to) return outcomes.set(paper.id, "unchanged");
        let saved = false;
        try {
          saved = await onUpdate(paper.id, { status: to }, { silent: true });
        } catch (error) {
          logger.error("Failed to change reading status", error);
        }
        return outcomes.set(paper.id, saved ? "changed" : "failed");
      }));
    }
    const results = targets.map((paper) => ({
      id: paper.id,
      title: paper.title || "Untitled",
      outcome: outcomes.get(paper.id)!,
    }));
    setReport((previous) => ({
      status: to,
      // A retry replaces only the rows it submitted.
      results: previous
        ? previous.results.map((row) => results.find((next) => next.id === row.id) ?? row)
        : results,
    }));
    setBusy(false);

    const changed = results.filter((result) => result.outcome === "changed").length;
    const lost = results.filter((result) => result.outcome === "failed").length;
    if (lost) toast.error(`${lost} of ${targets.length} could not be marked as ${to}`);
    else toast.success(`${changed} ${changed === 1 ? "paper" : "papers"} marked as ${to}`);
  };

  const apply = () => {
    if (!status) return;
    setReport(null);
    void change(status, selected);
  };

  const retry = () => {
    const ids = new Set(failed.map((result) => result.id));
    void change(report!.status, selected.filter((paper) => ids.has(paper.id)));
  };
  // Only what is still picked (and still in the library) can be submitted.
  const retryable = failed.filter((result) => selectedIds.has(result.id)).length;

  return (
    <div
      role="region"
      aria-label="Selected papers"
      // Below `lg` the whole page scrolls, so the actions stay at the thumb instead.
      className="shrink-0 border-b border-border-subtle bg-bg-surface px-3 py-2 sm:px-6 max-lg:fixed max-lg:inset-x-0 max-lg:bottom-[calc(3rem+1px+env(safe-area-inset-bottom))] max-lg:z-40 max-lg:max-h-[50vh] max-lg:overflow-y-auto max-lg:border-t max-lg:shadow-lg"
    >
      <div className="flex flex-wrap items-center gap-2">
        <p role="status" className="mr-auto text-small font-semibold text-text-primary">
          {selected.length} selected{hidden > 0 && ` (${hidden} hidden by search or filters)`}
        </p>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={busy || shown.every((paper) => selectedIds.has(paper.id))}
          onClick={() => onSelectionChange(new Set([...selectedIds, ...shownIds]))}
        >
          Select all {shown.length} shown
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={busy || selected.length === 0}
          onClick={() => {
            setReport(null);
            onSelectionChange(new Set());
          }}
        >
          Clear selection
        </Button>
        <div className="flex items-center gap-2">
          <select
            aria-label="New reading status"
            value={status}
            onChange={(event) => setStatus(event.target.value as ReadingStatus | "")}
            className="min-h-11 cursor-pointer max-sm:w-28 rounded-control border border-border-moderate bg-bg-base px-3 py-2 text-small text-text-primary focus:outline-hidden focus:ring-2 focus:ring-focus md:min-h-0"
          >
            <option value="">Set status…</option>
            <option value="To Read">To Read</option>
            <option value="Reading">Reading</option>
            <option value="Read">Read</option>
          </select>
          <Button type="button" variant="outline" disabled={busy || !status || selected.length === 0} onClick={apply}>
            {busy ? "Applying…" : "Apply"}
          </Button>
        </div>
        <CollectionExportMenu papers={{ selectedCount: selected.length }} onExport={onExport} />
      </div>

      {report && (
        <div className="mt-2 border-t border-border-subtle pt-2 text-small">
          <div className="flex flex-wrap items-center gap-2">
            <p role="status" className="mr-auto text-text-primary">
              {report.status}: {tally("changed")} changed, {tally("unchanged")} already set, {failed.length} failed
            </p>
            {failed.length > 0 && (
              <Button type="button" size="sm" disabled={busy || retryable === 0} onClick={retry}>
                Retry {retryable} failed
              </Button>
            )}
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setReport(null)}>
              Dismiss results
            </Button>
          </div>
          <ul
            aria-label="Status change results"
            tabIndex={0}
            className="max-h-24 overflow-y-auto rounded-sm focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus"
          >
            {[...failed, ...report.results.filter((result) => result.outcome !== "failed")].map((result) => (
              <li key={result.id} className="flex gap-2 py-0.5">
                <span className={result.outcome === "failed" ? "shrink-0 font-semibold text-destructive" : "shrink-0 text-text-secondary"}>
                  {result.outcome === "failed" ? "Failed" : result.outcome === "changed" ? "Changed" : "Already set"}
                </span>
                <span className="min-w-0 truncate text-text-primary">{result.title}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
