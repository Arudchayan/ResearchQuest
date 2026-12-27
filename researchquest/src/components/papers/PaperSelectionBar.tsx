import { useState } from "react";
import { toast } from "sonner";

import type { PaperUpdateOptions } from "../../hooks/usePapers";
import type { Paper, ReadingStatus } from "../../types/database";
import type { CitationStyle } from "../../utils/citation";
import { logger } from "../../utils/logger";
import type { PaperExportFormat } from "../../utils/paperExport";
import { READING_STATUSES, readingStatusText } from "../../utils/readingStatus";
import { Button } from "../ui/button";
import { CollectionExportMenu, type PaperExportScope } from "../ui/CollectionExportMenu";
import { Select } from "../ui/input";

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

const OUTCOME = { changed: "Changed", unchanged: "Already set", failed: "Failed" } satisfies Record<Outcome, string>;

/** Writes in flight at once, so a large selection is not one burst. */
const BATCH = 5;

/** What can be done to the picked papers. The last row of the list's column, so nothing is covered. */
export function PaperSelectionBar({ selected, shown, onSelectionChange, onExport, onUpdate }: PaperSelectionBarProps) {
  const [status, setStatus] = useState<ReadingStatus | "">("");
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);

  const shownIds = new Set(shown.map((paper) => paper.id));
  const selectedIds = new Set(selected.map((paper) => paper.id));
  const hidden = selected.filter((paper) => !shownIds.has(paper.id)).length;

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
    const name = `“${readingStatusText(to)}”`;
    if (lost) toast.error(`${lost} of ${targets.length} could not be marked as ${name}`);
    else toast.success(`${changed} ${changed === 1 ? "paper" : "papers"} marked as ${name}`);
  };

  return (
    <div role="region" aria-label="Selected papers" className="gutter shrink-0 border-t border-border-moderate bg-bg-elevated py-2">
      <div className="flex flex-wrap items-center gap-2">
        <p role="status" className="mr-auto font-semibold">
          {selected.length} selected{hidden > 0 && <span className="font-normal text-text-secondary"> ({hidden} hidden by search or filters)</span>}
        </p>
        <Button
          type="button"
          variant="ghost"
          disabled={busy || shown.every((paper) => selectedIds.has(paper.id))}
          onClick={() => onSelectionChange(new Set([...selectedIds, ...shownIds]))}
        >
          Select all {shown.length} shown
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={busy || selected.length === 0}
          onClick={() => {
            setReport(null);
            onSelectionChange(new Set());
          }}
        >
          Clear selection
        </Button>
        <Select aria-label="New reading status" value={status} onChange={(event) => setStatus(event.target.value as ReadingStatus | "")} className="w-32">
          <option value="">Set status</option>
          {READING_STATUSES.map((value) => <option key={value} value={value}>{readingStatusText(value)}</option>)}
        </Select>
        <Button
          type="button"
          variant="outline"
          disabled={busy || !status || selected.length === 0}
          onClick={() => {
            if (!status) return;
            setReport(null);
            void change(status, selected);
          }}
        >
          {busy ? "Applying…" : "Apply"}
        </Button>
        <CollectionExportMenu papers={{ selectedCount: selected.length }} onExport={onExport} />
      </div>
      {report && (
        <StatusReport
          report={report}
          busy={busy}
          // Only what is still picked, and still in the library, can be submitted.
          onRetry={(ids) => void change(report.status, selected.filter((paper) => ids.has(paper.id)))}
          retryable={selectedIds}
          onDismiss={() => setReport(null)}
        />
      )}
    </div>
  );
}

function StatusReport({ report, busy, retryable, onRetry, onDismiss }: {
  report: Report;
  busy: boolean;
  retryable: ReadonlySet<string>;
  onRetry: (ids: ReadonlySet<string>) => void;
  onDismiss: () => void;
}) {
  const having = (outcome: Outcome) => report.results.filter((result) => result.outcome === outcome);
  const failed = having("failed");
  const again = failed.filter((result) => retryable.has(result.id));
  return (
    <div className="mt-2 border-t border-border-subtle pt-2 text-small">
      <div className="flex flex-wrap items-center gap-2">
        <p role="status" className="mr-auto">
          {readingStatusText(report.status)}: {having("changed").length} changed, {having("unchanged").length} already set, {failed.length} failed
        </p>
        {failed.length > 0 && (
          <Button type="button" size="sm" disabled={busy || again.length === 0} onClick={() => onRetry(new Set(again.map((result) => result.id)))}>
            Retry {again.length} failed
          </Button>
        )}
        <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onDismiss}>Dismiss results</Button>
      </div>
      <ul aria-label="Status change results" tabIndex={0} className="max-h-24 overflow-y-auto">
        {[...failed, ...report.results.filter((result) => result.outcome !== "failed")].map((result) => (
          <li key={result.id} className="flex gap-2 py-0.5">
            <span className={result.outcome === "failed" ? "shrink-0 font-semibold text-destructive" : "shrink-0 text-text-secondary"}>
              {OUTCOME[result.outcome]}
            </span>
            <span className="min-w-0 truncate">{result.title}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
