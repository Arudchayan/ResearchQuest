import type { PaperShareDraft } from "../../lib/paperShareTarget";
import { useState, useCallback } from "react";
import { LoaderCircle } from "lucide-react";
import { useAppStore } from "../../store/appStore";
import { Button } from "../ui/button";
import { TabList, TabPanel } from "../ui/Tabs";
import { navigateToView } from "../../lib/softNavigation";
import { askBeforeLeaving } from "../../lib/unsavedText";
import type { CrossrefPaper, Paper, PaperDraft } from "../../types/database";
import type { CreatePapersOptions, PaperSearchOptions, PaperSearchPage } from "../../hooks/usePapers";
import { isValidUrl } from "../../utils/security";
import { usePaperSearch } from "../../hooks/usePaperSearchInternal";
import { useBibTeXImport } from "../../hooks/useBibTeXImport";
import {
  buildPaperPayload,
  findLibraryPaperByDoi,
  PAPER_DOI_ALREADY_IN_LIBRARY,
} from "../../utils/paperUtils";
import { resolveIdentifier, type Identifier } from "../../utils/identifier";
import { yearFilterError } from "../../utils/paperYearFilter";
import { DOISearchTab } from "./AddPaperTabs/DOISearchTab";
import { KeywordSearchTab } from "./AddPaperTabs/KeywordSearchTab";
import { ManualEntryTab } from "./AddPaperTabs/ManualEntryTab";
import { useManualEntry } from "./AddPaperTabs/useManualEntry";
import { BibTeXImportTab } from "./AddPaperTabs/BibTeXImportTab";

interface AddPaperViewProps {
  shareDraft?: PaperShareDraft;
  onAdd: (paperData: PaperDraft) => Promise<Paper | null>;
  onAddBatch?: (
    papersData: PaperDraft[],
    options?: CreatePapersOptions,
  ) => Promise<Paper[]>;
  /** A paper is about to be opened, so this form is no longer needed. */
  onOpenPaper?: (paper: Paper) => void;
  searchByDOI: (doi: string, signal?: AbortSignal) => Promise<CrossrefPaper | null>;
  searchByQuery: (
    query: string,
    options?: PaperSearchOptions,
    signal?: AbortSignal,
  ) => Promise<PaperSearchPage>;
}

type AddPaperTab = "doi" | "search" | "import" | "manual";

const TABS: readonly { value: AddPaperTab; label: string }[] = [
  { value: "doi", label: "DOI or link" },
  { value: "search", label: "Search" },
  { value: "import", label: "Import file" },
  { value: "manual", label: "By hand" },
];

const TAB_DESCRIPTIONS: Record<AddPaperTab, string> = {
  doi: "Look the record up, check it, then add it.",
  search: "Search Crossref, then choose the result to add.",
  import: "Check the entries of a BibTeX or RIS file, or a list of DOIs, before adding them.",
  manual: "For a paper that has no DOI and is not in Crossref. Only the title is needed.",
};

export function AddPaperView({ onAdd, onAddBatch, onOpenPaper, searchByDOI, searchByQuery, shareDraft }: AddPaperViewProps) {
  const [activeTab, setActiveTab] = useState<AddPaperTab>(shareDraft && !shareDraft.doi ? "manual" : "doi");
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
  const [arxivLink, setArxivLink] = useState<Identifier | null>(null);

  // Search State
  const [searchQuery, setSearchQuery] = useState("");
  const [resultLimit, setResultLimit] = useState("10");
  const [sortField, setSortField] = useState<"score" | "published" | "created" | "updated">("score");
  const [sortOrder, setSortOrder] = useState<"desc" | "asc">("desc");
  const [fromYear, setFromYear] = useState("");
  const [toYear, setToYear] = useState("");
  const yearError = yearFilterError({ from: fromYear, to: toYear, undated: "hide" });

  const [hasSearchedDOI, setHasSearchedDOI] = useState(false);
  const [hasSearchedQuery, setHasSearchedQuery] = useState(false);
  // importStats has no setter in the BibTeX hook, so tab switches hide its
  // banner via this flag instead; a fresh import re-arms it.
  const [importBannerVisible, setImportBannerVisible] = useState(false);

  // Clear results + errors + stats on tab switch; parsed entries/selection
  // stay owned by the BibTeX hook and text inputs are kept.
  const resetTabState = useCallback(() => {
    cancelSearch();
    setSearchError("");
    setImportError("");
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

  // Another tab can hold a paper typed by hand: "Keep editing" keeps it, and this form with it.
  const openPaper = useCallback((paper: Paper) => {
    askBeforeLeaving(() => {
      onOpenPaper?.(paper);
      setSelectedPaper(paper);
      navigateToView("papers", `/papers/${paper.id}`);
    });
  }, [onOpenPaper, setSelectedPaper]);

  const showSuccess = useCallback((msg: string, paper?: Paper | null) => {
    setSuccessMessage(msg);
    if (paper) openPaper(paper);
    setTimeout(() => setSuccessMessage(""), 4000);
  }, [openPaper]);

  const manual = useManualEntry({
    initial: { title: shareDraft?.title ?? "", url: shareDraft?.url ?? "" },
    onAdd,
    onAdded: (paper) => showSuccess("Paper added", paper),
  });

  const openTab = (tab: AddPaperTab) => {
    resetTabState();
    manual.clearErrors();
    setActiveTab(tab);
  };

  const handleDOISearchAction = async (doi: string) => {
    setHasSearchedDOI(true);
    setDuplicatePaper(null);
    const link = resolveIdentifier(doi);
    setArxivLink(link?.arxivUrl ? link : null);
    await performDOISearch(link?.doi ?? doi);
  };

  /** Adds a looked-up record, unless its DOI is already in the library. */
  const addFound = async (paper: CrossrefPaper, doi: string | undefined, reset: () => void) => {
    const existing = findLibraryPaperByDoi(useAppStore.getState().papers, doi);
    setDuplicatePaper(existing ?? null);
    if (existing) return;
    setIsAdding(true);
    try {
      const created = await onAdd(buildPaperPayload(paper));
      if (!created) return;
      showSuccess("Paper added", created);
      reset();
    } catch {
      setSearchError("Failed to add paper.");
    } finally {
      setIsAdding(false);
    }
  };

  const handleAddDoiResult = async () => {
    if (!doiResult) return;
    await addFound(arxivLink?.arxivUrl ? { ...doiResult, sourceUrl: arxivLink.arxivUrl } : doiResult, doiResult.doi ?? doiInput, () => {
      setDoiInput("");
      setDoiResult(null);
    });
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
    await addFound(selectedResult, selectedResult.doi, () => {
      setSearchQuery("");
      setSearchResults([]);
      setSelectedResult(null);
    });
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
    (activeTab === "manual" && manual.saving) ||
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

      <TabList group="add-paper" label="Add paper methods" value={activeTab} onChange={openTab} tabs={TABS} className="mb-4" />

      <div>
        {searchError && (activeTab === "doi" || activeTab === "search") && (
          <div role="alert" className="mb-4 rounded-control bg-destructive-bg p-3 text-small text-destructive">
            {searchError}
          </div>
        )}
        {duplicatePaper && isSearchTab && (
          <div
            role="status"
            className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-control border border-border-subtle bg-bg-elevated p-3 text-small text-text-primary"
          >
            <p>{PAPER_DOI_ALREADY_IN_LIBRARY}</p>
            <Button type="button" variant="outline" size="sm" onClick={() => openPaper(duplicatePaper)}>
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
          <TabPanel group="add-paper" value="doi">
            <DOISearchTab
              doiInput={doiInput}
              setDoiInput={setDoiInput}
              onSearch={handleDOISearchAction}
              onAdd={handleAddDoiResult}
              loading={searchLoading}
              isAdding={isAdding}
              doiResult={doiResult}
              arxivVersion={arxivLink?.arxivVersion}
              isValidUrl={isValidUrl}
            />
          </TabPanel>
        )}
        {activeTab === "search" && (
          <TabPanel group="add-paper" value="search">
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
          </TabPanel>
        )}
        {activeTab === "import" && (
          <TabPanel group="add-paper" value="import">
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
          </TabPanel>
        )}
        {activeTab === "manual" && (
          <TabPanel group="add-paper" value="manual">
            <ManualEntryTab entry={manual} onOpenExisting={openPaper} />
          </TabPanel>
        )}
      </div>
    </div>
  );
}
