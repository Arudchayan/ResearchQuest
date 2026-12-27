import { useState, useCallback, useMemo, useRef, useLayoutEffect } from "react";
import { parseBibTeXWithWarnings, type BibTeXEntry, type BibTeXWarnings } from "../utils/bibtexParser";
import { parseRIS } from "../utils/risParser";
import { validateFileSize } from "../utils/security";
import { logger } from "../utils/logger";
import { downloadFile } from "../utils/export";
import { buildImportReceipt, classifyImportRows } from "../utils/importPreflight";
import { lookupDoiList, MAX_DOI_LIST, splitDoiList } from "../utils/doiList";
import { useAppStore } from "../store/appStore";
import type { CreatePapersOptions, PaperRowResult } from "./usePapers";
import type { CrossrefPaper, Paper, PaperDraft } from "../types/database";

export interface ImportStats {
  success: number;
  failed: number;
  /** Sent but not written: found in the library, or refused as invalid. */
  skipped?: number;
}

/** State for importing a BibTeX or RIS file: preview, write, retry and receipt. */
export function useBibTeXImport(
  onAdd: (data: PaperDraft) => Promise<Paper | null>,
  onAddBatch?: (data: PaperDraft[], options?: CreatePapersOptions) => Promise<Paper[]>
) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [parsedEntries, setParsedEntries] = useState<BibTeXEntry[]>([]);
  const [selectedEntryIds, setSelectedEntryIds] = useState<Set<string>>(new Set());
  const [importProgress, setImportProgress] = useState<{ current: number; total: number } | null>(null);
  const [importStats, setImportStats] = useState<ImportStats | null>(null);
  const [parseWarnings, setParseWarnings] = useState<BibTeXWarnings | null>(null);
  const [results, setResults] = useState<Map<string, PaperRowResult>>(new Map());
  const [receipt, setReceipt] = useState<ReturnType<typeof buildImportReceipt> | null>(null);
  const library = useAppStore((state) => state.papers);
  // Entry id to the paper id its insert uses, stable across retries.
  const paperIds = useRef(new Map<string, string>());
  const operation = useRef({ epoch: 0, mode: "idle" as "idle" | "preview" | "import" });
  const owner = useAppStore(state => state.user?.id);
  const renderEpoch = operation.current.epoch;
  const current = useCallback((epoch: number) => operation.current.epoch === epoch, []);

  const rows = useMemo(
    () => classifyImportRows(parsedEntries, owner ? library.filter(paper => paper.user_id === owner) : library),
    [parsedEntries, library, owner],
  );

  const reset = useCallback((busy = true) => {
    setLoading(busy);
    setImportProgress(null);
    setError("");
    setParsedEntries([]);
    setSelectedEntryIds(new Set());
    setImportStats(null);
    setParseWarnings(null);
    setResults(new Map());
    setReceipt(null);
    paperIds.current = new Map();
  }, []);

  // The store subscription observes even an A→B→A change between renders.
  useLayoutEffect(() => {
    let observedOwner = useAppStore.getState().user?.id;
    const unsubscribe = useAppStore.subscribe(state => {
      if (state.user?.id === observedOwner) return;
      observedOwner = state.user?.id;
      operation.current = { epoch: operation.current.epoch + 1, mode: "idle" };
      reset(false);
    });
    return () => {
      unsubscribe();
      operation.current = { epoch: operation.current.epoch + 1, mode: "idle" };
    };
  }, [reset]);

  const preview = useCallback((entries: BibTeXEntry[]) => {
    setParsedEntries(entries);
    // Only new works start selected; a possible duplicate is opt-in.
    const { papers, user } = useAppStore.getState();
    const rows = classifyImportRows(entries, user ? papers.filter(paper => paper.user_id === user.id) : papers);
    setSelectedEntryIds(
      new Set(rows.filter((row) => row.status === "new").map((row) => row.entry.id))
    );
  }, []);

  const handleFileChange = useCallback(async (file: File) => {
    if (operation.current.mode === "import" || useAppStore.getState().user?.id !== owner) return;
    // Rejected replacements never destroy an accepted preview or retry receipt.
    // OR-accept file gate FIRST: accept when either the extension or the
    // MIME type matches. Never reject a valid file with an empty file.type
    // (Windows).
    const fileName = (file?.name ?? "").trim();
    const fileType = (file?.type ?? "");
    const isRis = /\.ris$/i.test(fileName) || /research-info-systems/i.test(fileType);
    if (!isRis && !/\.bib$/i.test(fileName) && !/bibtex/i.test(fileType)) {
      setError("Please upload a .bib or .ris file.");
      return;
    }

    const sizeValidation = validateFileSize(file);
    if (!sizeValidation.valid) {
      setError(sizeValidation.message || "File too large");
      return;
    }

    const epoch = ++operation.current.epoch;
    operation.current.mode = "preview";
    reset();
    try {
      const text = await file.text();
      if (!current(epoch)) return;
      const { entries, warnings } = isRis
        ? { entries: parseRIS(text), warnings: null }
        : parseBibTeXWithWarnings(text);
      setParseWarnings(
        warnings && (warnings.duplicateKeys.length > 0 || warnings.stringYears.length > 0)
          ? warnings
          : null
      );
      if (entries.length === 0) {
        setError(`No valid ${isRis ? "RIS" : "BibTeX"} entries found in file.`);
      } else {
        preview(entries);
      }
    } catch (err) {
      if (!current(epoch)) return;
      logger.error("Failed to parse file", err);
      setError("Failed to read that file.");
    } finally {
      if (current(epoch)) {
        operation.current.mode = "idle";
        setLoading(false);
      }
    }
  }, [reset, preview, owner, current]);

  const handleDoiList = useCallback(
    async (text: string, search: (doi: string) => Promise<CrossrefPaper | null>) => {
      if (operation.current.mode === "import" || useAppStore.getState().user?.id !== owner) return;
      const tokens = splitDoiList(text);
      if (tokens.length === 0 || tokens.length > MAX_DOI_LIST) {
        setError(`Paste between 1 and ${MAX_DOI_LIST} DOIs.`);
        return;
      }
      const epoch = ++operation.current.epoch;
      operation.current.mode = "preview";
      reset();
      try {
        const papers = useAppStore.getState().papers;
        const entries = await lookupDoiList(tokens, owner ? papers.filter(paper => paper.user_id === owner) : papers,
          doi => current(epoch) ? search(doi) : Promise.resolve(null),
          (done, total) => { if (current(epoch)) setImportProgress({ current: done, total }); },
        );
        if (current(epoch)) preview(entries);
      } catch (err) {
        if (current(epoch)) { logger.error("Failed to look up DOIs", err); setError("Failed to look up those DOIs."); }
      } finally {
        if (current(epoch)) {
          operation.current.mode = "idle";
          setLoading(false);
          setImportProgress(null);
        }
      }
    },
    [reset, preview, owner, current],
  );

  const handleImport = useCallback(async () => {
    if (operation.current.mode !== "idle" || !current(renderEpoch) || useAppStore.getState().user?.id !== owner) return 0;
    // Incomplete rows are never sent (no silent "Untitled" persist), and a row
    // already saved by an earlier attempt is never sent again.
    const sending = rows.filter(
      ({ entry, status }) =>
        selectedEntryIds.has(entry.id) &&
        status !== "incomplete" &&
        results.get(entry.id)?.outcome !== "imported"
    );
    if (sending.length === 0) return 0;
    const epoch = ++operation.current.epoch;
    operation.current.mode = "import";

    setLoading(true);
    setError("");
    setImportProgress({ current: 0, total: sending.length });

    const next = new Map(results);
    for (const { entry } of sending) next.set(entry.id, { outcome: "failed" });

    if (onAddBatch) {
      const ids = sending.map(({ entry }) => {
        const id = paperIds.current.get(entry.id) ?? crypto.randomUUID();
        paperIds.current.set(entry.id, id);
        return id;
      });
      try {
        await onAddBatch(sending.map((row) => row.draft), {
          ids,
          onRow: (index, result) => { if (current(epoch)) next.set(sending[index]!.entry.id, result); },
        });
      } catch (err) {
        if (current(epoch)) logger.error(`Failed to batch import papers`, err);
      }
    } else {
      for (const [index, { entry, draft }] of sending.entries()) {
        if (!current(epoch)) return 0;
        try {
          const paper = await onAdd(draft);
          if (!current(epoch)) return 0;
          if (paper) next.set(entry.id, { outcome: "imported", paperId: paper.id });
        } catch (err) {
          if (!current(epoch)) return 0;
          logger.error("Failed to import paper", err);
        }
        setImportProgress({ current: index + 1, total: sending.length });
      }
    }

    if (!current(epoch)) return 0;
    operation.current.mode = "idle";
    const outcomes = sending.map(({ entry }) => next.get(entry.id)!.outcome);
    const success = outcomes.filter((outcome) => outcome === "imported").length;
    const failed = outcomes.filter((outcome) => outcome === "failed").length;
    const skipped = sending.length - success - failed;

    setImportStats({ success, failed, ...(skipped > 0 && { skipped }) });
    setReceipt(buildImportReceipt(rows, next));
    setLoading(false);
    setImportProgress(null);

    // Clear only on full success; otherwise keep the list with just the failed
    // rows selected, ready to retry.
    if (failed === 0) {
      setParsedEntries([]);
      setSelectedEntryIds(new Set());
      setResults(new Map());
    } else {
      setResults(next);
      setSelectedEntryIds(
        new Set(
          sending
            .filter(({ entry }) => next.get(entry.id)!.outcome === "failed")
            .map(({ entry }) => entry.id)
        )
      );
      setError(
        `Imported ${success} of ${sending.length}; ${failed} failed \u2014 failed entries kept selected.`
      );
    }

    return success;
  }, [onAdd, onAddBatch, rows, results, selectedEntryIds, owner, renderEpoch, current]);

  const downloadReceipt = useCallback(() => {
    if (!receipt || !current(renderEpoch) || useAppStore.getState().user?.id !== owner) return;
    downloadFile(
      JSON.stringify({ entries: receipt }, null, 2),
      `import-receipt-${new Date().toISOString().slice(0, 10)}.json`,
      "application/json"
    );
  }, [receipt, owner, renderEpoch, current]);

  return {
    loading,
    error,
    setError,
    parsedEntries,
    rows,
    results,
    selectedEntryIds,
    setSelectedEntryIds,
    importProgress,
    importStats,
    parseWarnings,
    handleFileChange,
    handleDoiList,
    handleImport,
    downloadReceipt,
  };
}
