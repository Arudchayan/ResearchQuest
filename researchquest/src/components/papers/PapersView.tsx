import { compareNewestLibraryRows } from "../../lib/libraryContinuation";
import { LibraryLoadOlder } from "../ui/LibraryLoadOlder";
import { logger } from "../../utils/logger";
import { useState, useCallback, useRef, useEffect, useMemo } from "react";
import { useFilteredList } from "../../hooks/useFilteredList";
import {
  Plus,
  Search,
  BookOpen,
  X,
  ArrowUpDown,
  ArrowLeft,
  ListChecks,
} from "lucide-react";
import {
  CollectionExportMenu,
  type PaperExportFormat,
  type PaperExportScope,
} from "../ui/CollectionExportMenu";
import type { CitationStyle } from "../../utils/citation";
import { useLibraryPagingStore } from "../../store/libraryPagingStore";
import { useAppStore } from "../../store/appStore";
import { useShallow } from "zustand/react/shallow";
import { usePapers } from "../../hooks/usePapers";
import { subscribeAddPaper, takePaperShare, type PaperShareDraft } from "../../lib/paperShareTarget";
import { AddPaperView } from "../entities/AddPaperView";
import { PaperDetailView } from "../entities/PaperDetailView";
import { PaperCard } from "./PaperCard";
import { PaperSelectionBar } from "./PaperSelectionBar";
import { convertPapersToReferences, convertPapersToRIS } from "../../utils/paperBibliography";
import { PaperYearFilterControls } from "./PaperYearFilterControls";
import {
  EMPTY_YEAR_FILTER,
  isYearFilterActive,
  matchesYearFilter,
  paperPublicationYear,
  type PaperYearFilter,
} from "../../utils/paperYearFilter";
import { useVirtualizer } from "@tanstack/react-virtual";
import { SyncErrorNotice } from "../layout/SyncErrorNotice";
import { PaperCardSkeleton } from "../ui/Skeleton";
import { RouteUnavailableBanner } from "../ui/RouteUnavailable";
import { EmptyState } from "../ui/EmptyState";
import { PageHeader } from "../ui/PageHeader";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { cn } from "../../lib/utils";
import * as Dialog from "@radix-ui/react-dialog";
import type { Paper, ReadingStatus } from "../../types/database";
import { useTopicsStore } from "../../store/topicsStore";
import { usePaperTopicLinks } from "../../hooks/usePaperTopicLinks";
import { toast } from "sonner";
import {
  convertPapersToMarkdown,
  convertPapersToBibTeX,
  convertPapersToCSV,
  convertPapersToJSON,
  downloadFile,
} from "../../utils/export";
import { useUndoDelete } from "../../hooks/useUndoDelete";
import { clearPaperTopicOrigin, getPaperTopicOrigin } from "../../lib/paperTopicOrigin";
import { displayAuthor } from "../../utils/authorName";

type SortOption =
  | "updated_desc"
  | "updated_asc"
  | "created_desc"
  | "created_asc"
  | "title_asc"
  | "title_desc"
  | "year_desc"
  | "year_asc";

/**
 * Papers with no publication year go last in both directions. Equal years, and
 * the undated group, are ordered by title then id so ties never move.
 */
function comparePapersByYear(a: Paper, b: Paper, direction: 1 | -1): number {
  const yearA = paperPublicationYear(a);
  const yearB = paperPublicationYear(b);
  if (yearA !== yearB) {
    if (yearA === null) return 1;
    if (yearB === null) return -1;
    return (yearA - yearB) * direction;
  }
  const titleA = a.title || "";
  const titleB = b.title || "";
  if (titleA !== titleB) return titleA > titleB ? 1 : -1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function PapersView() {
  // ⚡ PERFORMANCE OPTIMIZATION:
  // Using useShallow to prevent unnecessary re-renders of the entire PapersView
  // when unrelated properties in the global appStore change.
  const {
    papers,
    papersLoading,
    selectedPaper,
    setSelectedPaper,
    userId,
    papersSyncError,
  } = useAppStore(
    useShallow((state) => ({
      papers: state.papers,
      papersLoading: state.papersLoading,
      selectedPaper: state.selectedPaper,
      setSelectedPaper: state.setSelectedPaper,
      userId: state.user?.id,
      papersSyncError: state.dataSyncErrors?.papers ?? null,
    })),
  );
  const {
    createPaper,
    createPapers,
    updatePaper,
    deletePaper,
    restorePaper,
    searchPaperByDOI,
    searchPapersByQuery,
  } = usePapers(userId);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [yearFilter, setYearFilter] = useState<PaperYearFilter>(EMPTY_YEAR_FILTER);
  const yearFilterActive = isYearFilterActive(yearFilter);
  const [statusFilter, setStatusFilter] = useState<ReadingStatus | "all">("all");
  // "all", "unassigned", or a topic id.
  const [topicFilter, setTopicFilter] = useState("all");
  const topics = useTopicsStore((state) => state.topics);
  const topicVersion = topics.map((t) => `${t.id}:${t.paper_count}`).join(",");
  const paperTopicLinks = usePaperTopicLinks(userId, topicFilter !== "all", topicVersion);
  const topicFilterActive = topicFilter !== "all";
  const statusFilterActive = statusFilter !== "all";
  const anyFilterActive = yearFilterActive || topicFilterActive || statusFilterActive;
  const [sortOption, setSortOption] = useState<SortOption>("updated_desc");
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [shareDraft, setShareDraft] = useState<PaperShareDraft>();
  useEffect(() => {
    const draft = takePaperShare();
    if (draft) {
      setShareDraft(draft);
      setIsAddDialogOpen(true);
    }
  }, []);
  useEffect(() => subscribeAddPaper(() => setIsAddDialogOpen(true)), []);
  const changeAddDialog = (open: boolean) => {
    if (!open) setShareDraft(undefined);
    setIsAddDialogOpen(open);
  };

  // `null` while selection mode is off. Held by id, so a paper stays picked
  // however the list is searched, filtered, sorted or virtualised.
  const [selection, setSelection] = useState<ReadonlySet<string> | null>(null);
  const selectButtonRef = useRef<HTMLButtonElement>(null);
  const toggleSelected = useCallback((paperId: string) => {
    setSelection((current) => {
      const next = new Set(current);
      if (!next.delete(paperId)) next.add(paperId);
      return next;
    });
  }, []);
  const exitSelection = () => {
    setSelection(null);
    selectButtonRef.current?.focus();
  };

  const searchInputRef = useRef<HTMLInputElement>(null);
  const parentRef = useRef<HTMLDivElement>(null);
  const detailsRef = useRef<HTMLDivElement>(null);
  const detailsOpenerRef = useRef<{ paperId: string; button: HTMLButtonElement } | null>(null);
  const closingTopicPaperRef = useRef<string | null>(null);

  const [columnCount, setColumnCount] = useState(1);

  useEffect(() => {
    const updateColumns = () => {
      if (window.innerWidth >= 1280) setColumnCount(3);
      else if (window.innerWidth >= 768) setColumnCount(2);
      else setColumnCount(1);
    };

    updateColumns();
    window.addEventListener("resize", updateColumns);
    return () => window.removeEventListener("resize", updateColumns);
  }, []);

  // Debounce the search input so filtering/re-virtualization only re-runs
  // once the user pauses typing.
  useEffect(() => {
    const timer = window.setTimeout(() => setSearchQuery(searchInput), 150);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const { handleDeleteWithUndo } = useUndoDelete(
    (paper: Paper) => deletePaper(paper.id),
    (paper: Paper) => restorePaper(paper),
    { entityLabel: "Paper" },
  );

  const handlePaperDelete = useCallback(
    async (paperId: string): Promise<boolean> => {
      const paper = papers.find((p) => p.id === paperId);
      if (!paper) return false;
      await handleDeleteWithUndo(paper);
      return true;
    },
    [papers, handleDeleteWithUndo],
  );

  const handleSelectPaper = useCallback(
    (paper: Paper, button: HTMLButtonElement) => {
      closingTopicPaperRef.current = null;
      detailsOpenerRef.current = { paperId: paper.id, button };
      clearPaperTopicOrigin();
      setSelectedPaper(paper);
    },
    [setSelectedPaper],
  );

  const closePaperDetails = () => {
    if (selectedPaper && getPaperTopicOrigin(selectedPaper.id)) {
      closingTopicPaperRef.current = selectedPaper.id;
    }
    clearPaperTopicOrigin();
    setSelectedPaper(null);
  };

  const comparePapers = useCallback((a: Paper, b: Paper) => {
    switch (sortOption) {
      case "updated_desc":
        return compareNewestLibraryRows(a, b);
      case "updated_asc":
        return a.updated_at > b.updated_at ? 1 : -1;
      case "created_desc":
        return b.created_at > a.created_at ? 1 : -1;
      case "created_asc":
        return a.created_at > b.created_at ? 1 : -1;
      case "title_asc":
        // Optimization: Use direct string comparison instead of localeCompare for better performance
        return (a.title || "") > (b.title || "")
          ? 1
          : (a.title || "") < (b.title || "")
            ? -1
            : 0;
      case "title_desc":
        // Optimization: Use direct string comparison instead of localeCompare for better performance
        return (b.title || "") > (a.title || "")
          ? 1
          : (b.title || "") < (a.title || "")
            ? -1
            : 0;
      case "year_desc":
        return comparePapersByYear(a, b, -1);
      case "year_asc":
        return comparePapersByYear(a, b, 1);
      default:
        return 0;
    }
  }, [sortOption]);

  const filteredPapers = useFilteredList(
    papers,
    searchQuery,
    useCallback(
      (paper: Paper) =>
        [
          paper.title || "",
          ...(paper.authors || []).map(displayAuthor),
          paper.doi || "",
          paper.abstract || "",
        ].join(" "),
      [],
    ),
    comparePapers,
    useCallback(
      (paper: Paper) => {
        if (!matchesYearFilter(paper, yearFilter)) return false;
        if (statusFilter !== "all" && paper.status !== statusFilter) return false;
        if (topicFilter === "all") return true;
        const memberOf = paperTopicLinks?.get(paper.id);
        if (topicFilter === "unassigned") return !!paperTopicLinks && !memberOf?.size;
        return !!memberOf?.has(topicFilter);
      },
      [yearFilter, statusFilter, topicFilter, paperTopicLinks],
    ),
  );

  // In library sort order, whatever the current search and filters show.
  const selectedPapers = useMemo(
    () => (selection ? papers.filter((paper) => selection.has(paper.id)).sort(comparePapers) : []),
    [papers, selection, comparePapers],
  );

  // Grid rows of cards. Year sorts put a heading row before the undated group.
  const rows = useMemo(() => {
    const result: (Paper[] | string)[] = [];
    const addCards = (cards: Paper[]) => {
      for (let i = 0; i < cards.length; i += columnCount) {
        result.push(cards.slice(i, i + columnCount));
      }
    };
    const undatedAt = sortOption.startsWith("year_")
      ? filteredPapers.findIndex((paper) => paperPublicationYear(paper) === null)
      : -1;
    if (undatedAt < 0) {
      addCards(filteredPapers);
    } else {
      addCards(filteredPapers.slice(0, undatedAt));
      result.push(`Unknown publication year (${filteredPapers.length - undatedAt})`);
      addCards(filteredPapers.slice(undatedAt));
    }
    return result;
  }, [filteredPapers, columnCount, sortOption]);

  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 240,
    overscan: 2,
  });

  // Re-measure rows when the column layout changes so cached row heights
  // never leak across breakpoints.
  useEffect(() => {
    rowVirtualizer.measure();
  }, [columnCount, rowVirtualizer]);

  const olderPage = useLibraryPagingStore((state) => state.pages.papers);
  const activeFilters = [
    searchQuery.trim() && `search “${searchQuery.trim()}”`,
    statusFilterActive && `status ${statusFilter}`,
    topicFilterActive &&
      `topic ${topicFilter === "unassigned" ? "Unassigned" : (topics.find((t) => t.id === topicFilter)?.name ?? "")}`,
    yearFilterActive &&
      (yearFilter.undated === "only"
        ? "undated only"
        : `years ${yearFilter.from.trim() || "any"}–${yearFilter.to.trim() || "any"}${yearFilter.undated === "include" ? " and undated" : ""}`),
  ].filter((part): part is string => Boolean(part));

  const handleExport = (
    format: PaperExportFormat,
    exportScope: PaperExportScope,
    style: CitationStyle,
  ) => {
    const exported =
      exportScope === "selected" ? selectedPapers : exportScope === "all" ? papers : filteredPapers;
    if (exported.length === 0) {
      toast.error("No papers to export");
      return;
    }

    const timestamp = new Date().toISOString().split("T")[0];
    let content = "";
    let filename = "";
    let type = "";

    try {
      switch (format) {
        case "markdown":
          content = convertPapersToMarkdown(exported);
          filename = `research-library-${exportScope}-${timestamp}.md`;
          type = "text/markdown";
          break;
        case "bibtex":
          content = convertPapersToBibTeX(exported);
          filename = `research-library-${exportScope}-${timestamp}.bib`;
          type = "text/plain";
          break;
        case "csv":
          content = convertPapersToCSV(exported);
          filename = `research-library-${exportScope}-${timestamp}.csv`;
          type = "text/csv";
          break;
        case "ris":
          content = convertPapersToRIS(exported);
          filename = `research-library-${exportScope}-${timestamp}.ris`;
          type = "application/x-research-info-systems";
          break;
        case "references":
          content = convertPapersToReferences(exported, style);
          filename = `references-${style}-${exportScope}-${timestamp}.md`;
          type = "text/markdown";
          break;
        case "json":
          content = convertPapersToJSON(exported);
          filename = `research-library-${exportScope}-${timestamp}.json`;
          type = "application/json";
          break;
      }

      downloadFile(content, filename, type);
      toast.success(
        `Exported ${exported.length} ${exportScope} papers as ${format === "references" ? `${style.toUpperCase()} references` : format.toUpperCase()}`,
      );
    } catch (err) {
      logger.error("Export failed", err);
      toast.error("Failed to export papers");
    }
  };

  return (
    <div className="relative flex h-full min-h-0 overflow-hidden bg-bg-base text-text-primary">
      {/* Main Content */}
      <div
        className={cn(
          "flex min-w-0 flex-1 flex-col",
          selectedPaper && "max-lg:invisible",
        )}
        onKeyDown={(event) => {
          // An open menu has already claimed its own Escape.
          if (selection && event.key === "Escape" && !event.defaultPrevented) exitSelection();
        }}
      >
        <PageHeader
          className="bg-bg-surface"
          title="Research Library"
          description="Manage and organize your research papers"
          actions={
            <>
              {!selection && (
                <CollectionExportMenu
                  papers={{
                    filters: activeFilters,
                    filteredCount: filteredPapers.length,
                    totalCount: papers.length,
                    partial: !!olderPage && !olderPage.done,
                  }}
                  onExport={handleExport}
                />
              )}

              <Button
                ref={selectButtonRef}
                type="button"
                variant="outline"
                disabled={!selection && papers.length === 0}
                onClick={() => {
                  if (selection) {
                    exitSelection();
                  } else {
                    if (selectedPaper) closePaperDetails();
                    setSelection(new Set());
                  }
                }}
              >
                <ListChecks aria-hidden="true" />
                {selection ? "Done selecting" : "Select"}
              </Button>

              <Button
                type="button"
                onClick={() => setIsAddDialogOpen(true)}
                variant="default"
              >
                <Plus aria-hidden="true" />
                Add Paper
              </Button>
            </>
          }
        />

        <div className="flex flex-col gap-4 border-b border-border-subtle bg-bg-surface p-4 sm:flex-row sm:items-center">
          <div className="relative min-w-0 flex-1 sm:max-w-md">
            <label htmlFor="papers-search-input" className="sr-only">Search library</label>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-tertiary" aria-hidden="true" />
            <Input
              id="papers-search-input"
              ref={searchInputRef}
              type="text"
              placeholder="Search library..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="bg-bg-base pl-10 pr-12 text-small"
              aria-label="Search papers"
            />
            {searchInput && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => {
                  setSearchInput("");
                  searchInputRef.current?.focus();
                }}
                className="absolute right-0 top-1/2 -translate-y-1/2 rounded-full text-text-tertiary hover:text-text-primary"
                aria-label="Clear search"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </Button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <ArrowUpDown className="h-4 w-4 text-text-tertiary" aria-hidden="true" />
            <select
              value={sortOption}
              onChange={(e) => setSortOption(e.target.value as SortOption)}
              className="min-h-11 min-w-[180px] cursor-pointer rounded-control border border-border-moderate bg-bg-base px-3 py-2 text-small text-text-primary focus:outline-hidden focus:ring-2 focus:ring-focus md:min-h-0"
              aria-label="Sort papers"
            >
              <option value="updated_desc">Last Updated (Newest)</option>
              <option value="updated_asc">Last Updated (Oldest)</option>
              <option value="created_desc">Date Added (Newest)</option>
              <option value="created_asc">Date Added (Oldest)</option>
              <option value="title_asc">Title (A-Z)</option>
              <option value="title_desc">Title (Z-A)</option>
              <option value="year_desc">Publication Year (Newest)</option>
              <option value="year_asc">Publication Year (Oldest)</option>
            </select>
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as ReadingStatus | "all")}
            className="min-h-11 cursor-pointer rounded-control border border-border-moderate bg-bg-base px-3 py-2 text-small text-text-primary focus:outline-hidden focus:ring-2 focus:ring-focus md:min-h-0"
            aria-label="Filter by reading status"
          >
            <option value="all">All statuses</option>
            <option value="To Read">To Read</option>
            <option value="Reading">Reading</option>
            <option value="Read">Read</option>
          </select>
          <div className="flex items-center gap-1">
            <select
              value={topicFilter}
              onChange={(e) => setTopicFilter(e.target.value)}
              className="min-h-11 max-w-[200px] cursor-pointer rounded-control border border-border-moderate bg-bg-base px-3 py-2 text-small text-text-primary focus:outline-hidden focus:ring-2 focus:ring-focus md:min-h-0"
              aria-label="Filter by topic"
            >
              <option value="all">All topics</option>
              <option value="unassigned">Unassigned</option>
              {topics.map((topic) => (
                <option key={topic.id} value={topic.id}>
                  {topic.name}
                </option>
              ))}
            </select>
            {topicFilterActive && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setTopicFilter("all")}
                aria-label="Clear topic filter"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </Button>
            )}
          </div>
          <PaperYearFilterControls value={yearFilter} onChange={setYearFilter} />
        </div>

        {selection && (
          <PaperSelectionBar
            selected={selectedPapers}
            shown={filteredPapers}
            onSelectionChange={setSelection}
            onExport={handleExport}
            onUpdate={updatePaper}
          />
        )}

        <SyncErrorNotice error={papersSyncError} resource="papers" className="mx-4 mt-4 shrink-0 sm:mx-6" />
        <RouteUnavailableBanner resource="papers" hasSelection={Boolean(selectedPaper)} className="mx-4 mt-4 sm:mx-6" />
        <div ref={parentRef} className="min-h-0 flex-1 overflow-auto p-4 sm:p-6">
          {papersLoading && papers.length === 0 ? (
            <div
              className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3"
              role="status"
              aria-label="Loading papers..."
            >
              {[...new Array(6)].map((_, i) => (
                <PaperCardSkeleton key={i} />
              ))}
            </div>
          ) : filteredPapers.length === 0 ? !papersSyncError && (
            <EmptyState
              className="py-20"
              icon={<BookOpen className="h-6 w-6" />}
              title={searchQuery.trim() || anyFilterActive ? "No matches found" : "No papers found"}
              description={
                searchQuery.trim() || anyFilterActive
                  ? "Try a different keyword, widen the year range, or clear your filters."
                  : "Start building your library by adding your first research paper."
              }
              action={
                searchQuery.trim() || anyFilterActive ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setYearFilter(EMPTY_YEAR_FILTER);
                      setStatusFilter("all");
                      setTopicFilter("all");
                      setSearchInput("");
                      searchInputRef.current?.focus();
                    }}
                  >
                    Clear filters
                  </Button>
                ) : (
                  <Button type="button" onClick={() => setIsAddDialogOpen(true)}>
                    <Plus aria-hidden="true" />
                    Add Paper
                  </Button>
                )
              }
            />
          ) : (
            <div
              style={{
                height: `${rowVirtualizer.getTotalSize()}px`,
                width: "100%",
                position: "relative",
              }}
            >
              {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                const row = rows[virtualRow.index] ?? [];
                const heading = typeof row === "string" ? row : null;

                return (
                  <div
                    key={virtualRow.key}
                    data-index={virtualRow.index}
                    ref={rowVirtualizer.measureElement}
                    style={{
                      position: "absolute",
                      top: 0,
                      left: 0,
                      width: "100%",
                      transform: `translateY(${virtualRow.start}px)`,
                      display: "grid",
                      gridTemplateColumns:
                        columnCount === 3
                          ? "repeat(3, minmax(0, 1fr))"
                          : columnCount === 2
                            ? "repeat(2, minmax(0, 1fr))"
                            : "repeat(1, minmax(0, 1fr))",
                    }}
                    className="gap-6 pb-6"
                  >
                    {heading && (
                      <h2 className="col-span-full text-small font-semibold text-text-secondary">
                        {heading}
                      </h2>
                    )}
                    {typeof row !== "string" && row.map((paper) => (
                      <div key={paper.id} className="min-w-0">
                        <PaperCard
                          paper={paper}
                          highlightQuery={searchQuery}
                          onSelect={handleSelectPaper}
                          onToggle={selection ? toggleSelected : undefined}
                          selected={selection?.has(paper.id)}
                        />
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          )}
        </div>
        <LibraryLoadOlder table="papers" />
        {/* Room to scroll the last card out from under the phone action bar. */}
        {selection && <div aria-hidden="true" className="h-48 shrink-0 lg:hidden" />}
      </div>

      {/* Detail Drawer (Sheet) — Radix Dialog in non-modal mode: provides
          role="dialog", Escape-to-close, and focus return, while the desktop
          side-by-side list stays interactive (lg:relative, lg:w-[500px]).
          Outside-close applies on mobile overlay only; on lg the list must
          stay clickable so selecting another paper swaps details instead of
          closing the drawer. */}
      <Dialog.Root
        open={!!selectedPaper}
        modal={false}
        onOpenChange={(open) => {
          if (!open) closePaperDetails();
        }}
      >
        {selectedPaper && (
          <Dialog.Content
            ref={detailsRef}
            aria-describedby={undefined}
            onCloseAutoFocus={(event) => {
              if (detailsRef.current) return;
              const opener = detailsOpenerRef.current;
              const fromList = opener?.paperId === selectedPaper.id;
              const fromTopic = closingTopicPaperRef.current === selectedPaper.id;
              if (!fromList && !fromTopic) return;
              if (fromList) detailsOpenerRef.current = null;
              if (fromTopic) closingTopicPaperRef.current = null;
              event.preventDefault();
              // Non-modal dismissal must not take focus from a control outside the drawer.
              if (document.activeElement !== document.body) return;
              const button = fromList ? opener.button : Array.from(
                parentRef.current?.querySelectorAll<HTMLButtonElement>("button[data-paper-id]") ?? [],
              ).find((candidate) => candidate.dataset.paperId === selectedPaper.id);
              if (button?.isConnected && !button.closest("[inert]")) {
                button.focus({ preventScroll: fromList });
              }
              if (document.activeElement === document.body) {
                searchInputRef.current?.focus({ preventScroll: true });
              }
            }}
            onEscapeKeyDown={closePaperDetails}
            onInteractOutside={(event) => {
              if (
                typeof window !== "undefined" &&
                window.matchMedia("(min-width: 1024px)").matches
              ) {
                event.preventDefault();
                return;
              }
              closePaperDetails();
            }}
            className="absolute inset-0 z-20 flex h-full min-h-0 w-full flex-col border-l-0 bg-bg-surface shadow-lg lg:relative lg:inset-auto lg:w-[500px] lg:border-l lg:border-border-subtle"
          >
            <div className="flex items-center justify-between border-b border-border-subtle bg-bg-elevated/70 p-4">
              <div className="flex items-center gap-3">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={closePaperDetails}
                  className="-ml-2 rounded-full lg:hidden"
                  aria-label="Back to papers"
                >
                  <ArrowLeft aria-hidden="true" />
                </Button>
                <Dialog.Title className="font-semibold text-text-primary">
                  Paper Details
                </Dialog.Title>
              </div>
              <Dialog.Close asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Close details"
                  className="hidden rounded-full lg:inline-flex"
                >
                  <X aria-hidden="true" />
                </Button>
              </Dialog.Close>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
              <PaperDetailView
                paper={selectedPaper}
                onUpdate={updatePaper}
                onDelete={handlePaperDelete}
                onLookupDoi={searchPaperByDOI}
              />
            </div>
          </Dialog.Content>
        )}
      </Dialog.Root>

      {/* Add Paper Dialog */}
      <Dialog.Root open={isAddDialogOpen} onOpenChange={changeAddDialog}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-overlay backdrop-blur-xs animate-fade-in" />
          <Dialog.Content
            aria-describedby={undefined}
            className="fixed left-[50%] top-[50%] z-50 max-h-[85vh] w-[90vw] max-w-[1000px] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-surface border border-border-subtle bg-bg-surface p-0 shadow-lg focus:outline-hidden animate-slide-in"
          >
            <div className="flex items-center justify-between border-b border-border-subtle p-4">
              <Dialog.Title className="px-2 text-body-lg font-semibold text-text-primary">
                Add New Paper
              </Dialog.Title>
              <Dialog.Close asChild>
                <Button type="button" variant="ghost" size="icon" aria-label="Close">
                  <X aria-hidden="true" />
                </Button>
              </Dialog.Close>
            </div>
            <div className="max-h-[calc(85vh-60px)] overflow-auto">
              <AddPaperView
                shareDraft={shareDraft}
                onAdd={async (data) => {
                  const paper = await createPaper(data);
                  if (paper) changeAddDialog(false);
                  return paper;
                }}
                onAddBatch={async (data) => {
                  const newPapers = await createPapers(data);
                  if (newPapers.length > 0) changeAddDialog(false);
                  return newPapers;
                }}
                onExistingPaper={() => changeAddDialog(false)}
                searchByDOI={searchPaperByDOI}
                searchByQuery={searchPapersByQuery}
              />
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
