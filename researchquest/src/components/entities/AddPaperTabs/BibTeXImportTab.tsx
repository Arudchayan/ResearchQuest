import { useLayoutEffect, useState } from "react";
import { Upload, AlertCircle, Loader, Plus } from "lucide-react";
import type { BibTeXWarnings } from "../../../utils/bibtexParser";
import type { ImportRow, ImportStatus } from "../../../utils/importPreflight";
import type { PaperRowResult } from "../../../hooks/usePapers";
import type { ImportStats } from "../../../hooks/useBibTeXImport";
import { displayAuthors } from "../../../utils/authorName";
import { useAppStore } from "../../../store/appStore";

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
  useLayoutEffect(() => {
    let observedOwner = useAppStore.getState().user?.id;
    return useAppStore.subscribe(state => {
      if (state.user?.id === observedOwner) return;
      observedOwner = state.user?.id;
      setDoiList("");
    });
  }, []);
  const importing = loading && rows.length > 0;
  const selected = rows.filter(
    ({ entry, status }) => selectedEntryIds.has(entry.id) && status !== "incomplete",
  );
  const retrying =
    selected.length > 0 &&
    selected.every(({ entry }) => results?.get(entry.id)?.outcome === "failed");

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!importing) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);

    if (!importing && e.dataTransfer.files && e.dataTransfer.files[0]) {
      onFileSelect(e.dataTransfer.files[0]);
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!importing && e.target.files && e.target.files[0]) {
      onFileSelect(e.target.files[0]);
      e.target.value = "";
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <label htmlFor="bibtex-file-upload" className="block text-sm font-medium mb-3">Upload BibTeX or RIS File (.bib, .ris)</label>
        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`border-2 border-dashed rounded-lg p-6 text-center relative transition-colors ${
            isDragging
              ? "border-primary-500 bg-primary-50 dark:bg-primary-900/10"
              : "border-border-subtle hover:bg-bg-base"
          }`}
        >
          <input
            id="bibtex-file-upload"
            type="file"
            accept=".bib,.ris"
            disabled={importing}
            onChange={handleFileInputChange}
            aria-invalid={!!error}
            aria-describedby={error ? "bibtex-error" : undefined}
            className="absolute inset-0 opacity-0 cursor-pointer"
          />
          <div className="flex flex-col items-center gap-2 text-text-secondary pointer-events-none">
            <Upload className={`w-8 h-8 ${isDragging ? "text-primary-600" : "text-primary-500"}`} />
            <p className="font-medium">
              {isDragging ? "Drop your file here" : "Click to upload or drag and drop"}
            </p>
          </div>
        </div>
      </div>

      {onLookupDois && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!importing) onLookupDois(doiList);
          }}
        >
          <label htmlFor="doi-list" className="block text-sm font-medium mb-2">
            Or paste DOIs, one per line
          </label>
          <textarea
            id="doi-list"
            value={doiList}
            onChange={(event) => setDoiList(event.target.value)}
            rows={3}
            className="w-full px-3 py-2 border rounded-lg bg-bg-base"
          />
          <button
            type="submit"
            disabled={importing || !doiList.trim()}
            className="mt-2 px-4 py-2 border border-border-moderate rounded-lg text-sm font-medium hover:bg-bg-elevated focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2 disabled:opacity-70 disabled:cursor-not-allowed"
          >
            Look up DOIs
          </button>
        </form>
      )}

      {error && (
        <div
          id="bibtex-error"
          role="alert"
          className="p-4 bg-destructive-bg border border-destructive/20 text-destructive rounded-lg flex items-center gap-2"
        >
          <AlertCircle className="w-5 h-5" />
          {error}
        </div>
      )}

      {parseWarnings &&
        (parseWarnings.duplicateKeys.length > 0 || parseWarnings.stringYears.length > 0) && (
          <div
            role="status"
            className="p-4 bg-bg-elevated border border-border-subtle rounded-lg text-sm"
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
        <div className="p-4 bg-bg-elevated border border-border-subtle rounded-lg text-sm flex flex-wrap items-center justify-between gap-3">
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
            <button
              type="button"
              onClick={onDownloadReceipt}
              className="font-medium text-primary-500 hover:text-primary-600 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
            >
              Download receipt
            </button>
          )}
        </div>
      )}

      {rows.length > 0 && (
        <div className="space-y-4">
          <p className="text-sm text-text-secondary">{summarize(rows)}</p>
          <p className="text-sm text-text-secondary">
            {selected.length} papers selected
          </p>
          <div className="max-h-[400px] overflow-y-auto border rounded-lg divide-y">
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
                <div key={entry.id} className="p-3 flex items-start gap-3 hover:bg-bg-base">
                  <input
                    id={`bibtex-entry-${entry.id}`}
                    type="checkbox"
                    checked={selectedEntryIds.has(entry.id)}
                    onChange={() => toggleEntrySelection(entry.id)}
                    disabled={importing || locked}
                    className="mt-1 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                  />
                  <label htmlFor={`bibtex-entry-${entry.id}`} className="flex-1 min-w-0 cursor-pointer">
                    <p className="font-medium truncate">{hasTitle ? entry.title : "Untitled"}</p>
                    <p className="text-sm text-text-secondary truncate">{displayAuthors(entry.authors ?? [])}</p>
                    <p className="text-xs text-text-secondary">
                      <span
                        className={`font-medium ${outcome === "failed" || status === "incomplete" ? "text-destructive" : ""}`}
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
          <button
            type="button"
            onClick={onImport}
            disabled={loading || selected.length === 0}
            className="w-full py-2 bg-primary-500 text-white rounded-lg flex justify-center items-center gap-2 hover:bg-primary-600 transition-colors focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-primary-500 focus-visible:outline-offset-2 disabled:opacity-70 disabled:cursor-not-allowed"
          >
            {loading ? <Loader className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
            {retrying ? "Retry failed" : "Import Selected"} ({selected.length})
          </button>
        </div>
      )}
    </div>
  );
}
