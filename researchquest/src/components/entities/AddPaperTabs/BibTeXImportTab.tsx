import { useState } from "react";
import type { BibTeXWarnings } from "../../../utils/bibtexParser";
import type { ImportRow, ImportStatus } from "../../../utils/importPreflight";
import type { PaperRowResult } from "../../../hooks/usePapers";
import type { ImportStats } from "../../../hooks/useBibTeXImport";
import { cn } from "../../../lib/utils";
import { displayAuthors } from "../../../utils/authorName";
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
  parseWarnings?: BibTeXWarnings | null;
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

      {parseWarnings &&
        (parseWarnings.duplicateKeys.length > 0 || parseWarnings.stringYears.length > 0) && (
          <div
            role="status"
            className="rounded-control bg-bg-elevated p-3 text-small"
          >
            {parseWarnings.duplicateKeys.length > 0 && (
              <p>
                {parseWarnings.duplicateKeys.length} duplicate entry key(s) renamed (
                {parseWarnings.duplicateKeys.slice(0, 3).join(", ")}
                {parseWarnings.duplicateKeys.length > 3 ? ", …" : ""}) — review before
                importing.
              </p>
            )}
            {parseWarnings.stringYears.length > 0 && (
              <p>
                {parseWarnings.stringYears.length} @string-defined year(s) could not be
                resolved and were left out.
              </p>
            )}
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
            <p>{selected.length} papers selected</p>
          </div>
          <div className="max-h-96 divide-y divide-border-subtle overflow-y-auto border-y border-border-subtle">
            {rows.map(({ entry, status, problem, match }) => {
              const hasTitle = Boolean(entry.title?.trim());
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
                  />
                  <label htmlFor={`bibtex-entry-${entry.id}`} className="min-w-0 flex-1 cursor-pointer py-1">
                    <p className="truncate font-semibold">{hasTitle ? entry.title : "Untitled"}</p>
                    <p className="truncate text-caption text-text-secondary">{displayAuthors(entry.authors ?? [])}</p>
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
