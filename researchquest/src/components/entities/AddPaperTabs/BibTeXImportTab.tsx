import { useState } from "react";
import type { ImportRow, ImportStatus } from "../../../utils/importPreflight";
import type { PaperRowResult } from "../../../hooks/usePapers";
import type { ImportStats } from "../../../hooks/useBibTeXImport";
import { cn } from "../../../lib/utils";
import { displayAuthors, shortAuthors } from "../../../utils/authorName";
import { PaperNotices } from "../../papers/PaperNotices";
import { Button } from "../../ui/button";
import { Checkbox, Textarea } from "../../ui/input";
import { Label } from "../../ui/label";

const STATUS_LABELS: Record<ImportStatus, string> = {
  new: "New",
  possible: "Possible duplicate",
  existing: "Already in library",
  repeat: "Repeated in file",
  incomplete: "Incomplete",
};

const ROW_RESULT_LABELS: Record<PaperRowResult["outcome"], string> = {
  imported: "Imported",
  existing: "Already in library",
  invalid: "Incomplete",
  failed: "Failed",
};

function summarize(rows: ImportRow[]): string {
  const counts = (Object.keys(STATUS_LABELS) as ImportStatus[]).flatMap((status) => {
    const count = rows.filter((row) => row.status === status).length;
    return count ? [`${count} ${STATUS_LABELS[status].toLowerCase()}`] : [];
  });
  return `${rows.length} ${rows.length === 1 ? "entry" : "entries"}: ${counts.join(", ")}`;
}

/** The saved or earlier work a row matches, enough to compare by eye. */
function matchSummary({ title, authors, publication_date }: NonNullable<ImportRow["match"]>) {
  const details = [displayAuthors(authors.slice(0, 3)), publication_date?.slice(0, 4)]
    .filter(Boolean)
    .join(", ");
  return details ? `${title} (${details})` : title;
}

interface BibTeXImportTabProps {
  onFileSelect: (file: File) => void;
  onImport: () => Promise<void>;
  onLookupDois?: (text: string) => void;
  loading: boolean;
  error: string;
  rows: ImportRow[];
  results?: ReadonlyMap<string, PaperRowResult>;
  onDownloadReceipt?: () => void;
  selectedEntryIds: Set<string>;
  toggleEntrySelection: (id: string) => void;
  importProgress: { current: number; total: number } | null;
  importStats?: ImportStats | null;
  /** What concerns the file as a whole. */
  parseWarnings?: string[];
}

export function BibTeXImportTab({
  onFileSelect,
  onImport,
  onLookupDois,
  loading,
  error,
  rows,
  results,
  onDownloadReceipt,
  selectedEntryIds,
  toggleEntrySelection,
  importStats,
  parseWarnings,
}: BibTeXImportTabProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [doiList, setDoiList] = useState("");
  const selected = rows.filter(
    ({ entry, status }) => selectedEntryIds.has(entry.id) && status !== "incomplete",
  );
  const noted = rows.filter(({ entry }) => entry.notes).length;
  const retrying =
    selected.length > 0 &&
    selected.every(({ entry }) => results?.get(entry.id)?.outcome === "failed");

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);

    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      onFileSelect(e.dataTransfer.files[0]);
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      onFileSelect(e.target.files[0]);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <Label htmlFor="bibtex-file-upload">BibTeX or RIS file</Label>
        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={cn("relative mt-1 rounded-control border border-dashed border-border-moderate p-6 text-center text-text-secondary has-focus-visible:outline-2 has-focus-visible:outline-focus", isDragging ? "border-primary-500 bg-primary-50" : "hover:bg-bg-elevated")}
        >
          <input
            id="bibtex-file-upload"
            type="file"
            accept=".bib,.ris"
            onChange={handleFileInputChange}
            aria-invalid={!!error}
            aria-describedby={error ? "bibtex-error" : undefined}
            className="absolute inset-0 opacity-0 cursor-pointer"
          />
          <p className="pointer-events-none">{isDragging ? "Drop the file here" : "Choose a .bib or .ris file, or drop one here"}</p>
        </div>
      </div>

      {onLookupDois && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            onLookupDois(doiList);
          }}
        >
          <Label htmlFor="doi-list">Or paste DOIs, one per line</Label>
          <Textarea
            id="doi-list"
            value={doiList}
            onChange={(event) => setDoiList(event.target.value)}
            rows={3}
            className="mt-1"
          />
          <Button type="submit" variant="outline" disabled={loading || !doiList.trim()} className="mt-2">
            Look up DOIs
          </Button>
        </form>
      )}

      {error && (
        <p id="bibtex-error" role="alert" className="rounded-control bg-destructive-bg p-3 text-small text-destructive">
          {error}
        </p>
      )}

      {!!parseWarnings?.length && (
        <div role="status" className="rounded-control bg-bg-elevated p-3 text-small">
          {parseWarnings.map((warning) => <p key={warning}>{warning}</p>)}
        </div>
      )}

      {importStats && (
        <div className="rounded-control bg-bg-elevated p-3 text-small flex flex-wrap items-center justify-between gap-3">
          <p role="status">
            Imported {importStats.success} of{" "}
            {importStats.success + importStats.failed + (importStats.skipped ?? 0)} entries
            {importStats.skipped ? ` — ${importStats.skipped} skipped` : ""}
            {importStats.failed > 0
              ? ` — ${importStats.failed} failed.`
              : importStats.skipped
                ? "."
                : " successfully."}
          </p>
          {onDownloadReceipt && (
            <Button type="button" variant="outline" size="sm" onClick={onDownloadReceipt}>
              Download receipt
            </Button>
          )}
        </div>
      )}

      {rows.length > 0 && (
        <div className="space-y-4">
          <div className="text-small text-text-secondary">
            <p>{summarize(rows)}</p>
            <p>{selected.length} {selected.length === 1 ? "paper" : "papers"} selected</p>
            {noted > 0 && (
              <p>
                {noted} {noted === 1 ? "entry has" : "entries have"} details to check, or that are not
                imported. They are listed below and in the receipt.
              </p>
            )}
          </div>
          <div className="max-h-96 divide-y divide-border-subtle overflow-y-auto border-y border-border-subtle">
            {rows.map(({ entry, draft, status, problem, match }) => {
              const hasTitle = Boolean(draft.title.trim());
              const notesId = `bibtex-notes-${entry.id}`;
              const outcome = results?.get(entry.id)?.outcome;
              const label = outcome
                ? ROW_RESULT_LABELS[outcome]
                : entry.problem ??
                (status === "incomplete" && !hasTitle
                  ? "Missing title"
                  : STATUS_LABELS[status]);
              const locked = outcome
                ? outcome !== "failed"
                : status !== "new" && status !== "possible";
              return (
                <div key={entry.id} className="flex items-start gap-1 py-1 hover:bg-bg-elevated">
                  <Checkbox
                    id={`bibtex-entry-${entry.id}`}
                    checked={selectedEntryIds.has(entry.id)}
                    onChange={() => toggleEntrySelection(entry.id)}
                    disabled={locked}
                    aria-describedby={entry.notes && notesId}
                  />
                  <div className="min-w-0 flex-1 space-y-1 py-1">
                    <label htmlFor={`bibtex-entry-${entry.id}`} className="block cursor-pointer">
                      <p className="truncate font-semibold">{hasTitle ? draft.title : "Untitled"}</p>
                      <p className="truncate text-caption text-text-secondary">{shortAuthors(draft.authors)}</p>
                      <p className="text-caption text-text-secondary">
                        <span
                          className={cn("font-semibold", (outcome === "failed" || status === "incomplete") && "text-destructive")}
                        >
                          {label}
                        </span>
                        {!outcome && problem && hasTitle && !entry.problem && `: ${problem}`}
                        {!outcome && status === "possible" && match &&
                          ` of ${matchSummary(match)}. Tick to import it anyway.`}
                      </p>
                    </label>
                    {entry.notes && (
                      <ul id={notesId} className="wrap-break-word text-caption text-text-secondary">
                        {entry.notes.map((note) => <li key={note}>{note}</li>)}
                      </ul>
                    )}
                    <PaperNotices notices={entry.notices} />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex justify-end">
            <Button type="button" onClick={() => void onImport()} disabled={loading || selected.length === 0}>
              {retrying ? "Retry failed" : "Import selected"} ({selected.length})
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
