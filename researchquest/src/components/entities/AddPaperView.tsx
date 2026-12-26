import type { PaperShareDraft } from "../../lib/paperShareTarget";
import { useState, useCallback } from "react";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { useAppStore } from "../../store/appStore";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { navigateToView } from "../../lib/softNavigation";
import type { CrossrefPaper, Paper, PaperDraft } from "../../types/database";
import {
  DOI_PATTERN,
  sanitizeDoiInput,
  type CreatePapersOptions,
  type PaperSearchOptions,
  type PaperSearchPage,
} from "../../hooks/usePapers";
import { isValidUrl } from "../../utils/security";
import { displayAuthors } from "../../utils/authorName";
import { usePaperSearch } from "../../hooks/usePaperSearchInternal";
import { useBibTeXImport } from "../../hooks/useBibTeXImport";
import {
  buildPaperPayload,
  findLibraryPaperByDoi,
  findLikelyDuplicate,
  PAPER_DOI_ALREADY_IN_LIBRARY,
  parseManualAuthors,
} from "../../utils/paperUtils";
import { parseArxivUrl, type ArxivLink } from "../../utils/arxiv";
import { yearFilterError } from "../../utils/paperYearFilter";
import { DOISearchTab } from "./AddPaperTabs/DOISearchTab";
import { KeywordSearchTab } from "./AddPaperTabs/KeywordSearchTab";
import { ManualEntryTab, type ManualEntryErrors } from "./AddPaperTabs/ManualEntryTab";
import { BibTeXImportTab } from "./AddPaperTabs/BibTeXImportTab";

interface AddPaperViewProps {
  shareDraft?: PaperShareDraft;
  onAdd: (paperData: PaperDraft) => Promise<Paper | null>;
  onAddBatch?: (
    papersData: PaperDraft[],
    options?: CreatePapersOptions,
  ) => Promise<Paper[]>;
  onExistingPaper?: (paper: Paper) => void;
  searchByDOI: (doi: string, signal?: AbortSignal) => Promise<CrossrefPaper | null>;
  searchByQuery: (
    query: string,
    options?: PaperSearchOptions,
    signal?: AbortSignal,
  ) => Promise<PaperSearchPage>;
}

const TAB_LABELS: Record<"doi" | "search" | "import" | "manual", string> = {
  doi: "DOI or link",
  search: "Search",
  import: "Import file",
  manual: "By hand",
};

const TAB_DESCRIPTIONS: Record<keyof typeof TAB_LABELS, string> = {
  doi: "Look the record up, check it, then add it.",
  search: "Search Crossref, then choose the result to add.",
  import: "Check the entries of a BibTeX or RIS file, or a list of DOIs, before adding them.",
  manual: "For a paper that has no DOI and is not in Crossref. Only the title is needed.",
};

export const MAX_MANUAL_AUTHORS = 50;

export { parseManualAuthors };

/**
 * Accept either a plain draft (current builder shape) or a
 * `{ draft, urlWarning }` wrapper (warn-on-drop builder shape).
 * Forward-compat shim: builders still return plain drafts today, so the
 * warning currently fires one layer down in useEntityCrud; if a builder
 * adopts the wrapper shape this unwraps it without other changes.
 */
function toDraftAndWarning(
  built: unknown,
): { draft: PaperDraft; urlWarning?: string } {
  if (
    typeof built === "object" &&
    built !== null &&
    "draft" in built &&
    typeof (built as { draft?: unknown }).draft === "object" &&
    (built as { draft?: unknown }).draft !== null
  ) {
    const wrapped = built as { draft: PaperDraft; urlWarning?: string };
    return { draft: wrapped.draft, urlWarning: wrapped.urlWarning };
  }
  return { draft: built as PaperDraft };
}

export function AddPaperView({ onAdd, onAddBatch, onExistingPaper, searchByDOI, searchByQuery, shareDraft }: AddPaperViewProps) {
  const [activeTab, setActiveTab] = useState<"doi" | "search" | "manual" | "import">(shareDraft && !shareDraft.doi ? "manual" : "doi");
  const [successMessage, setSuccessMessage] = useState("");
  const [isAdding, setIsAdding] = useState(false);
  const [duplicatePaper, setDuplicatePaper] = useState<Paper | null>(null);
  const setSelectedPaper = useAppStore((state) => state.setSelectedPaper);

  const {
    loading: searchLoading,
    error: searchError,
    setError: setSearchError,
    doiResult,
    setDoiResult,
    searchResults,
    setSearchResults,
    selectedResult,
    setSelectedResult,
    performDOISearch,
    performQuerySearch,
    hasMore,
    loadMore,
    cancel: cancelSearch,
  } = usePaperSearch({ searchByDOI, searchByQuery });

  const {
    loading: importLoading,
    error: importError,
    setError: setImportError,
    rows: importRows,
    results: importResults,
    downloadReceipt,
    selectedEntryIds,
    setSelectedEntryIds,
    importProgress,
    importStats,
    parseWarnings,
    handleFileChange,
    handleDoiList,
    handleImport,
  } = useBibTeXImport(onAdd, onAddBatch);

  // DOI State
  const [doiInput, setDoiInput] = useState(shareDraft?.doi ?? "");
  // Set when the last lookup came from an arXiv link rather than a DOI.
  const [arxivLink, setArxivLink] = useState<ArxivLink | null>(null);

  // Search State
  const [searchQuery, setSearchQuery] = useState("");
  const [resultLimit, setResultLimit] = useState("10");
  const [sortField, setSortField] = useState<"score" | "published" | "created" | "updated">("score");
  const [sortOrder, setSortOrder] = useState<"desc" | "asc">("desc");
  const [fromYear, setFromYear] = useState("");
  const [toYear, setToYear] = useState("");
  const yearError = yearFilterError({ from: fromYear, to: toYear, undated: "hide" });

  // Manual State
  const [manualTitle, setManualTitle] = useState(shareDraft?.title ?? "");
  const [manualAuthors, setManualAuthors] = useState("");
  const [manualDoi, setManualDoi] = useState("");
  const [manualUrl, setManualUrl] = useState(shareDraft?.url ?? "");
  const [manualYear, setManualYear] = useState("");
  const [manualVenue, setManualVenue] = useState("");
  const [manualType, setManualType] = useState("");
  const [manualAbstract, setManualAbstract] = useState("");
  const [manualLoading, setManualLoading] = useState(false);
  const [manualErrors, setManualErrors] = useState<ManualEntryErrors>({});
  // A likely duplicate of the form as submitted; editing a field drops it.
  const [manualMatch, setManualMatch] = useState<{ paper: Paper; form: string } | null>(null);
  const manualForm = JSON.stringify([manualTitle, manualAuthors, manualYear, manualDoi]);
  const [hasSearchedDOI, setHasSearchedDOI] = useState(false);
  const [hasSearchedQuery, setHasSearchedQuery] = useState(false);
  // importStats has no setter in the BibTeX hook, so tab switches hide its
  // banner via this flag instead; a fresh import re-arms it.
  const [importBannerVisible, setImportBannerVisible] = useState(false);

  const clearManualFieldError = useCallback(
    (field: keyof ManualEntryErrors) => {
      setManualErrors((prev) =>
        prev[field] ? { ...prev, [field]: undefined } : prev,
      );
    },
    [],
  );

  // Clear results + errors + stats on tab switch; parsed entries/selection
  // stay owned by the BibTeX hook and text inputs are kept.
  const resetTabState = useCallback(() => {
    cancelSearch();
    setSearchError("");
    setImportError("");
    setManualErrors({});
    setDoiResult(null);
    setSearchResults([]);
    setSelectedResult(null);
    setHasSearchedDOI(false);
    setHasSearchedQuery(false);
    setImportBannerVisible(false);
    setDuplicatePaper(null);
  }, [
    cancelSearch,
    setSearchError,
    setImportError,
    setDoiResult,
    setSearchResults,
    setSelectedResult,
  ]);

  const showSuccess = useCallback((msg: string, paper?: Paper | null) => {
    setSuccessMessage(msg);
    if (paper) {
      setSelectedPaper(paper);
      navigateToView("papers", `/papers/${paper.id}`);
    }
    setTimeout(() => setSuccessMessage(""), 4000);
  }, [setSelectedPaper]);

  const openExistingPaper = useCallback(
    (paper: Paper) => {
      setSelectedPaper(paper);
      navigateToView("papers", `/papers/${paper.id}`);
      onExistingPaper?.(paper);
    },
    [onExistingPaper, setSelectedPaper],
  );

  const handleDOISearchAction = async (doi: string) => {
    setHasSearchedDOI(true);
    setDuplicatePaper(null);
    const link = parseArxivUrl(doi);
    setArxivLink(link);
    await performDOISearch(link?.doi ?? doi);
  };

  const handleAddDoiResult = async () => {
    if (!doiResult) return;
    const existing = findLibraryPaperByDoi(
      useAppStore.getState().papers,
      doiResult.doi ?? doiInput,
    );
    if (existing) {
      setDuplicatePaper(existing);
      toast.warning(PAPER_DOI_ALREADY_IN_LIBRARY, {
        action: {
          label: "Open",
          onClick: () => openExistingPaper(existing),
        },
      });
      return;
    }
    setIsAdding(true);
    try {
      const { draft, urlWarning } = toDraftAndWarning(
        buildPaperPayload(
          arxivLink ? { ...doiResult, sourceUrl: arxivLink.url } : doiResult,
        ),
      );
      const created = await onAdd(draft);
      if (created) {
        showSuccess("Paper added", created);
        if (urlWarning) toast.warning(urlWarning);
        setDoiInput("");
        setDoiResult(null);
        setDuplicatePaper(null);
      }
    } catch (err) {
      setSearchError("Failed to add paper.");
    } finally {
      setIsAdding(false);
    }
  };

  const handleQuerySearchAction = async (query: string) => {
    if (yearError) return;
    setHasSearchedQuery(true);
    await performQuerySearch(query, {
      rows: parseInt(resultLimit),
      sort: sortField,
      order: sortOrder,
      ...(fromYear.trim() && { fromYear: Number(fromYear) }),
      ...(toYear.trim() && { toYear: Number(toYear) }),
    });
  };

  // The typed DOI or query stays put; focus returns to it for the next try.
  const handleCancelSearch = () => {
    cancelSearch();
    if (activeTab === "doi") setHasSearchedDOI(false);
    else setHasSearchedQuery(false);
    document.getElementById(activeTab === "doi" ? "view-doi-input" : "view-search-input")?.focus();
  };

  const handleAddSelectedResult = async () => {
    if (!selectedResult) return;
    setIsAdding(true);
    try {
      const { draft, urlWarning } = toDraftAndWarning(
        buildPaperPayload(selectedResult),
      );
      const created = await onAdd(draft);
      if (created) {
        showSuccess("Paper added", created);
        if (urlWarning) toast.warning(urlWarning);
        setSearchQuery("");
        setSearchResults([]);
        setSelectedResult(null);
      }
    } catch (err) {
      setSearchError("Failed to add paper.");
    } finally {
      setIsAdding(false);
    }
  };

  const handleManualAdd = async (confirmed = false) => {
    if (!manualTitle.trim()) {
      setManualErrors({ title: "Title is required" });
      return;
    }
    const authors = parseManualAuthors(manualAuthors);
    if (authors.length > MAX_MANUAL_AUTHORS) {
      setManualErrors({
        submit: `Too many authors (max ${MAX_MANUAL_AUTHORS}).`,
      });
      return;
    }
    const trimmedDoi = manualDoi.trim();
    if (trimmedDoi) {
      const normalized = sanitizeDoiInput(trimmedDoi);
      if (!DOI_PATTERN.test(normalized)) {
        setManualErrors({
          doi: "Invalid DOI format. Expected e.g. 10.1038/nature12373.",
        });
        return;
      }
    }
    const trimmedUrl = manualUrl.trim();
    if (trimmedUrl && !isValidUrl(trimmedUrl)) {
      setManualErrors({
        url: "Invalid URL protocol. Only http:, https:, and mailto: URLs are allowed.",
      });
      return;
    }
    const trimmedYear = manualYear.trim();
    if (trimmedYear) {
      const year = Number(trimmedYear);
      if (!/^\d{4}$/.test(trimmedYear) || year < 1000 || year > new Date().getFullYear() + 1) {
        setManualErrors({ year: "Enter a four-digit publication year, e.g. 2019." });
        return;
      }
    }
    const trimmedVenue = manualVenue.trim();
    const trimmedAbstract = manualAbstract.trim();
    setManualErrors({});
    setManualLoading(true);
    try {
      const paperData: PaperDraft = {
        title: manualTitle.trim(),
        authors,
        captured_from: "manual",
        ...(trimmedDoi ? { doi: sanitizeDoiInput(trimmedDoi) } : {}),
        ...(trimmedUrl ? { source_url: trimmedUrl } : {}),
        ...(trimmedYear ? { publication_date: trimmedYear } : {}),
        ...(trimmedVenue ? { venue: trimmedVenue } : {}),
        ...(manualType ? { work_type: manualType } : {}),
        ...(trimmedAbstract ? { abstract: trimmedAbstract } : {}),
      };
      const match = findLikelyDuplicate(paperData, useAppStore.getState().papers);
      if (match && !confirmed) {
        setManualMatch({ paper: match, form: manualForm });
        return;
      }
      setManualMatch(null);
      const created = await onAdd(paperData);
      if (created) {
        showSuccess("Paper added", created);
        setManualTitle(""); setManualAuthors(""); setManualDoi(""); setManualUrl("");
        setManualYear(""); setManualVenue(""); setManualType(""); setManualAbstract("");
      }
    } catch (err) {
      setManualErrors({ submit: "Failed to add paper." });
    } finally {
      setManualLoading(false);
    }
  };

  const handleImportAction = async () => {
    await handleImport();
    // The importStats banner (role=status) announces the outcome; no success
    // toast here avoids a double announcement.
    setImportBannerVisible(true);
  };

  const isSearchTab = activeTab === "doi" || activeTab === "search";
  const isBusy =
    (isSearchTab && searchLoading) ||
    (activeTab === "manual" && manualLoading) ||
    (activeTab === "import" && importLoading);
  const emptyState =
    activeTab === "doi" &&
    hasSearchedDOI &&
    !searchLoading &&
    !doiResult &&
    !searchError
      ? "No paper matched that DOI or link. Try a keyword search or create the record manually."
      : activeTab === "search" &&
          hasSearchedQuery &&
          !searchLoading &&
          searchResults.length === 0 &&
          !searchError
        ? "No Crossref results matched those keywords. Try broader terms or add the paper manually."
        : null;

  return (
    <div>
      {shareDraft?.error && (
        <p role="alert" className="mb-4 text-destructive">{shareDraft.error}</p>
      )}
      {successMessage && (
        <p role="status" className="mb-4 rounded-control bg-success-bg p-3 text-success">{successMessage}</p>
      )}

      <div
        className="mb-4 flex gap-1 overflow-x-auto border-b border-border-subtle"
        role="tablist"
        aria-label="Add paper methods"
        onKeyDown={(event) => {
          const tabs = ["doi", "search", "import", "manual"] as const;
          const currentIndex = tabs.indexOf(activeTab);
          let nextIndex = currentIndex;

          switch (event.key) {
            case "ArrowRight":
              nextIndex = (currentIndex + 1) % tabs.length;
              break;
            case "ArrowLeft":
              nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
              break;
            case "Home":
              nextIndex = 0;
              break;
            case "End":
              nextIndex = tabs.length - 1;
              break;
            default:
              return;
          }

          event.preventDefault();
          const nextTab = tabs[nextIndex]!;
          resetTabState();
          setActiveTab(nextTab);
          document.getElementById(`tab-${nextTab}`)?.focus();
        }}
      >
        {(["doi", "search", "import", "manual"] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            tabIndex={activeTab === tab ? 0 : -1}
            aria-selected={activeTab === tab}
            aria-controls={`tabpanel-${tab}`}
            id={`tab-${tab}`}
            onClick={() => {
              resetTabState();
              setActiveTab(tab);
            }}
            className={cn(
              "control-size -mb-px whitespace-nowrap border-b-2 px-3 text-small -outline-offset-2",
              activeTab === tab ? "border-primary-500 font-semibold" : "border-transparent text-text-secondary hover:text-text-primary",
            )}
          >
            {TAB_LABELS[tab]}
          </button>
        ))}
      </div>

      <div>
        {searchError && (activeTab === "doi" || activeTab === "search") && (
          <div role="alert" className="mb-4 rounded-control bg-destructive-bg p-3 text-small text-destructive">
            {searchError}
          </div>
        )}
        {duplicatePaper && activeTab === "doi" && (
          <div
            role="status"
            className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-control border border-border-subtle bg-bg-elevated p-3 text-small text-text-primary"
          >
            <p>{PAPER_DOI_ALREADY_IN_LIBRARY}</p>
            <Button type="button" variant="outline" size="sm" onClick={() => openExistingPaper(duplicatePaper)}>
              Open existing paper
            </Button>
          </div>
        )}
        <p className="mb-4 text-text-secondary">{TAB_DESCRIPTIONS[activeTab]}</p>
        {isBusy && (
          <div className="mb-4 flex items-center gap-2 text-small text-text-secondary" role="status" aria-live="polite">
            <LoaderCircle className="h-4 w-4 animate-spin text-primary-500" aria-hidden="true" />
            {activeTab === "doi" && "Looking up this record…"}
            {activeTab === "search" && "Searching Crossref…"}
            {activeTab === "import" && (importProgress ? `Importing ${importProgress.current} of ${importProgress.total} papers…` : "Reading your entries…")}
            {activeTab === "manual" && "Adding your paper to the library…"}
            {isSearchTab && (
              <Button type="button" variant="outline" size="sm" onClick={handleCancelSearch}>
                Cancel lookup
              </Button>
            )}
          </div>
        )}
        {emptyState && (
          <p className="mb-4 rounded-control bg-bg-elevated p-3 text-small" role="status">
            {emptyState}
          </p>
        )}
        {activeTab === "doi" && (
          <div role="tabpanel" id="tabpanel-doi" aria-labelledby="tab-doi">
            <DOISearchTab
              doiInput={doiInput}
              setDoiInput={setDoiInput}
              onSearch={handleDOISearchAction}
              onAdd={handleAddDoiResult}
              loading={searchLoading}
              isAdding={isAdding}
              doiResult={doiResult}
              arxivVersion={arxivLink?.version}
              isValidUrl={isValidUrl}
            />
          </div>
        )}
        {activeTab === "search" && (
          <div role="tabpanel" id="tabpanel-search" aria-labelledby="tab-search">
            <KeywordSearchTab
              searchQuery={searchQuery}
              setSearchQuery={setSearchQuery}
              onSearch={handleQuerySearchAction}
              onAdd={handleAddSelectedResult}
              loading={searchLoading}
              isAdding={isAdding}
              searchResults={searchResults}
              selectedResult={selectedResult}
              setSelectedResult={setSelectedResult}
              hasMore={hasMore}
              onLoadMore={loadMore}
              resultLimit={resultLimit}
              setResultLimit={setResultLimit}
              sortField={sortField}
              setSortField={setSortField}
              sortOrder={sortOrder}
              setSortOrder={setSortOrder}
              fromYear={fromYear}
              setFromYear={setFromYear}
              toYear={toYear}
              setToYear={setToYear}
              yearError={yearError}
              isValidUrl={isValidUrl}
            />
          </div>
        )}
        {activeTab === "import" && (
          <div role="tabpanel" id="tabpanel-import" aria-labelledby="tab-import">
            <BibTeXImportTab
              onFileSelect={handleFileChange}
              onImport={handleImportAction}
              onLookupDois={(text) => void handleDoiList(text, searchByDOI)}
              loading={importLoading}
              error={importError}
              rows={importRows}
              results={importResults}
              onDownloadReceipt={downloadReceipt}
              selectedEntryIds={selectedEntryIds}
              toggleEntrySelection={(id: string) => {
                const next = new Set(selectedEntryIds);
                if (next.has(id)) {
                  next.delete(id);
                } else {
                  next.add(id);
                }
                setSelectedEntryIds(next);
              }}
              importProgress={importProgress}
              importStats={importBannerVisible ? importStats : null}
              parseWarnings={parseWarnings}
            />
          </div>
        )}
        {activeTab === "manual" && (
          <div role="tabpanel" id="tabpanel-manual" aria-labelledby="tab-manual">
            <ManualEntryTab
              manualTitle={manualTitle} setManualTitle={setManualTitle}
              manualAuthors={manualAuthors} setManualAuthors={setManualAuthors}
              manualDoi={manualDoi} setManualDoi={setManualDoi}
              manualUrl={manualUrl} setManualUrl={setManualUrl}
              manualYear={manualYear} setManualYear={setManualYear}
              manualVenue={manualVenue} setManualVenue={setManualVenue}
              manualType={manualType} setManualType={setManualType}
              manualAbstract={manualAbstract} setManualAbstract={setManualAbstract}
              onAdd={() => handleManualAdd()}
              loading={manualLoading}
              errors={manualErrors}
              clearFieldError={clearManualFieldError}
            />
            {manualMatch?.form === manualForm && (
              <div role="alert" className="mt-4 flex flex-wrap items-center gap-3 rounded-control border border-border-subtle bg-bg-elevated p-3 text-small text-text-primary">
                <p className="basis-full">
                  Possible duplicate: “{manualMatch.paper.title}” by{" "}
                  {displayAuthors(manualMatch.paper.authors.slice(0, 3))} (
                  {manualMatch.paper.publication_date?.slice(0, 4)}) is already in your library.
                </p>
                <Button type="button" variant="outline" size="sm" onClick={() => openExistingPaper(manualMatch.paper)}>
                  Open existing paper
                </Button>
                <Button type="button" size="sm" disabled={manualLoading} onClick={() => void handleManualAdd(true)}>
                  Add anyway
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
