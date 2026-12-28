import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import { useShallow } from "zustand/react/shallow";

import { usePapers } from "../../hooks/usePapers";
import { useRecordCount } from "../../hooks/useRecordCount";
import { useRecordRoute } from "../../hooks/useRecordRoute";
import { useUndoDelete } from "../../hooks/useUndoDelete";
import { subscribeAddPaper, takePaperShare, type PaperShareDraft } from "../../lib/paperShareTarget";
import { focusRecord } from "../../lib/recordFocus";
import { useAppStore } from "../../store/appStore";
import { useHasOlder } from "../../store/libraryPagingStore";
import type { Paper } from "../../types/database";
import { shortAuthors } from "../../utils/authorName";
import type { CitationStyle } from "../../utils/citation";
import { citationKeyParts } from "../../utils/citationKey";
import { highlightMatch } from "../../utils/highlight";
import { exportPapers, type PaperExportFormat } from "../../utils/paperExport";
import { AddPaperView } from "../entities/AddPaperView";
import { SyncErrorNotice } from "../layout/SyncErrorNotice";
import { Button } from "../ui/button";
import { ExportMenuItems, type PaperExportScope } from "../ui/CollectionExportMenu";
import { Dialog, DialogContent } from "../ui/Dialog";
import { EmptyState } from "../ui/EmptyState";
import { LibraryLoadOlder } from "../ui/LibraryLoadOlder";
import { NoMatches } from "../ui/NoMatches";
import { MenuItem, MenuSeparator, MenuSub } from "../ui/Menu";
import { RefreshMenuItem } from "../ui/RefreshMenuItem";
import { RouteUnavailableBanner } from "../ui/RouteUnavailable";
import { Row, RowList, RowListSkeleton } from "../ui/RowList";
import { ScrollPane, SplitView } from "../ui/SplitView";
import { ReadingStatusLabel } from "../ui/StatusLabel";
import { Toolbar } from "../ui/Toolbar";
import { ViewHeader } from "../ui/ViewHeader";
import { PaperFilterFields } from "./PaperFilterFields";
import { PaperInspector } from "./PaperInspector";
import { PaperSelectionBar } from "./PaperSelectionBar";
import { PAPER_SORTS, usePaperList, type PaperList } from "./usePaperList";

/** "Yao 2022": how a paper is referred to. The name gives way before the year does. */
function citationMargin(paper: Paper) {
  const { author, year } = citationKeyParts(paper);
  if (!author && !year) return null;
  return (
    <span className="flex min-w-0 gap-1 @md:justify-end">
      {author && <span className="truncate">{author}</span>}{" "}
      {year && <span>{year}</span>}
    </span>
  );
}

function PaperRow({ paper, query, open, picked, onOpen, onPick }: {
  paper: Paper;
  query: string;
  open: boolean;
  /** Undefined outside selection mode. */
  picked: boolean | undefined;
  onOpen: (paper: Paper) => void;
  onPick: (paper: Paper) => void;
}) {
  const title = paper.title || "Untitled";
  const page = paper.status === "Reading" ? paper.reading_position?.split(" of ")[0] : undefined;
  return (
    <Row
      label={title}
      verb="Open paper"
      margin={citationMargin(paper)}
      title={highlightMatch(title, query)}
      serif
      secondary={paper.authors?.length ? highlightMatch(shortAuthors(paper.authors), query) : "No author"}
      trailing={<ReadingStatusLabel status={paper.status} detail={page && (page.endsWith("%") ? page : `p. ${page}`)} />}
      selected={open}
      {...(picked === undefined
        ? { onOpen: () => onOpen(paper) }
        : { checked: picked, checkVerb: "Select paper", onCheckedChange: () => onPick(paper) })}
    />
  );
}

/** What stands in for the rows when there are none to show. */
function NoPapers({ narrowed, onClear, onAdd }: { narrowed: boolean; onClear: () => void; onAdd: () => void }) {
  return narrowed ? <NoMatches table="papers" onClear={onClear} /> : (
    <EmptyState
      title="No papers yet"
      description="Add one by DOI, arXiv link or title, or import a BibTeX or RIS file."
      action={<Button type="button" onClick={onAdd}>Add paper</Button>}
    />
  );
}

/** The library's search, filters and order. */
function PaperToolbar({ list, inputRef }: { list: PaperList; inputRef: Ref<HTMLInputElement> }) {
  return (
    <Toolbar
      noun="papers"
      search={{ value: list.searchInput, onChange: list.setSearchInput, placeholder: "Search titles, authors, abstracts", inputRef }}
      filters={<PaperFilterFields value={list.filters} onChange={list.setFilters} topics={list.topics} />}
      active={list.active}
      onClearFilters={list.clearFilters}
      sort={{ value: list.sort, onChange: list.setSort, options: PAPER_SORTS }}
    />
  );
}

export function PapersView() {
  const { papers, loading, selected, setSelected, userId, syncError } = useAppStore(
    useShallow((state) => ({
      papers: state.papers,
      loading: state.papersLoading,
      selected: state.selectedPaper,
      setSelected: state.setSelectedPaper,
      userId: state.user?.id,
      syncError: state.dataSyncErrors?.papers ?? null,
    })),
  );
  const crud = usePapers(userId);
  const list = usePaperList(papers, userId);
  const { shown, compare } = list;
  const count = useRecordCount("papers", papers.length);
  const partial = useHasOlder("papers");
  const searchRef = useRef<HTMLInputElement>(null);

  const [adding, setAdding] = useState(false);
  const [shareDraft, setShareDraft] = useState<PaperShareDraft>();
  useEffect(() => {
    const draft = takePaperShare();
    if (!draft) return;
    setShareDraft(draft);
    setAdding(true);
  }, []);
  useEffect(() => subscribeAddPaper(() => setAdding(true)), []);
  /** The paper the Add dialog closed on, which gets focus instead of the button that opened it. */
  const landedOn = useRef<string | null>(null);
  /** Counts the times the dialog closed: the late answer to an add that was given up must leave the next one alone. */
  const closings = useRef(0);
  const changeAdding = (open: boolean) => {
    if (!open) {
      setShareDraft(undefined);
      closings.current += 1;
    }
    setAdding(open);
  };

  const { deletePaper, restorePaper } = crud;
  const { handleDeleteWithUndo } = useUndoDelete(
    (paper: Paper) => deletePaper(paper.id),
    (paper: Paper) => restorePaper(paper),
    { entityLabel: "Paper" },
  );

  const { open, close } = useRecordRoute("papers", selected, setSelected);

  // `null` while selection mode is off. Held by id, so a paper stays picked
  // however the list is searched, filtered, sorted or virtualised.
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  const pick = useCallback((paper: Paper) => {
    setPicked((current) => {
      const next = new Set(current);
      if (!next.delete(paper.id)) next.add(paper.id);
      return next;
    });
  }, []);
  const stopPicking = () => {
    const row = document.activeElement?.closest<HTMLElement>("[data-row-key]")?.dataset["rowKey"];
    setPicked(null);
    focusRecord(row ?? shown.find((paper) => picked?.has(paper.id))?.id ?? shown[0]?.id ?? "");
  };
  // In library order, whatever the search and filters show.
  const pickedPapers = useMemo(
    () => (picked ? papers.filter((paper) => picked.has(paper.id)).sort(compare) : []),
    [papers, picked, compare],
  );

  const handleExport = (format: PaperExportFormat, scope: PaperExportScope, style: CitationStyle) => {
    const chosen = { selected: pickedPapers, filtered: shown, all: papers }[scope];
    exportPapers(chosen, format, format === "references" ? `references-${style}-${scope}` : `papers-${scope}`, style);
  };

  const more: ReactNode = (
    <>
      <MenuItem
        disabled={papers.length === 0}
        onSelect={() => {
          if (selected) close();
          setPicked(new Set());
          if (shown[0]) focusRecord(shown[0].id);
        }}
      >
        Select papers
      </MenuItem>
      <MenuSub label="Export">
        <ExportMenuItems
          papers={{
            filters: list.narrowedBy,
            filteredCount: shown.length,
            totalCount: papers.length,
            partial,
          }}
          onExport={handleExport}
        />
      </MenuSub>
      <MenuSeparator />
      <RefreshMenuItem resource="papers" />
    </>
  );

  return (
    <SplitView
      inspector={selected && (
        <PaperInspector
          paper={selected}
          onClose={close}
          onUpdate={crud.updatePaper}
          onDelete={handleDeleteWithUndo}
          onLookupDoi={crud.searchPaperByDOI}
        />
      )}
    >
      <ViewHeader
        title="Papers"
        count={count}
        matches={list.narrowedBy.length > 0 ? shown.length : undefined}
        countLabel="papers"
        more={picked ? undefined : more}
        action={picked ? (
          <Button key="done" type="button" variant="outline" onClick={stopPicking}>Done</Button>
        ) : (
          <Button key="add" type="button" onClick={() => setAdding(true)}>Add paper</Button>
        )}
      />
      <PaperToolbar list={list} inputRef={searchRef} />
      <SyncErrorNotice error={syncError} className="mx-4 my-2 md:mx-6" />
      <RouteUnavailableBanner resource="papers" hasSelection={Boolean(selected)} className="mx-4 my-2 md:mx-6" />
      <ScrollPane
        onKeyDown={(event) => {
          if (!picked || event.key !== "Escape" || event.defaultPrevented) return;
          event.preventDefault();
          stopPicking();
        }}
      >
        {loading && papers.length === 0 ? (
          <RowListSkeleton label="Loading papers" />
        ) : shown.length > 0 ? (
          <RowList
            label="Papers"
            items={shown}
            getKey={(paper) => paper.id}
            selectedKey={selected?.id}
            heading={(_, index) => list.undated?.from === index && `No publication year (${list.undated.count})`}
          >
            {(paper) => (
              <PaperRow
                paper={paper}
                query={list.query}
                open={paper.id === selected?.id}
                picked={picked?.has(paper.id)}
                onOpen={open}
                onPick={pick}
              />
            )}
          </RowList>
        ) : (
          !syncError && (
            <NoPapers
              narrowed={list.narrowedBy.length > 0}
              onAdd={() => setAdding(true)}
              onClear={() => {
                list.setSearchInput("");
                list.clearFilters();
                searchRef.current?.focus();
              }}
            />
          )
        )}
        <LibraryLoadOlder table="papers" />
      </ScrollPane>
      {picked && (
        <PaperSelectionBar
          selected={pickedPapers}
          shown={shown}
          onSelectionChange={setPicked}
          onExport={handleExport}
          onUpdate={crud.updatePaper}
        />
      )}

      <Dialog open={adding} onOpenChange={changeAdding}>
        <DialogContent
          title="Add paper"
          size="lg"
          onCloseAutoFocus={(event) => {
            if (!landedOn.current) return;
            event.preventDefault();
            focusRecord(landedOn.current);
            landedOn.current = null;
          }}
        >
          <AddPaperView
            shareDraft={shareDraft}
            onAdd={async (data) => {
              const before = closings.current;
              const paper = await crud.createPaper(data);
              if (!paper || closings.current !== before) return null;
              landedOn.current = paper.id;
              changeAdding(false);
              return paper;
            }}
            onAddBatch={crud.createPapers}
            onExistingPaper={(paper) => {
              landedOn.current = paper.id;
              changeAdding(false);
            }}
            searchByDOI={crud.searchPaperByDOI}
            searchByQuery={crud.searchPapersByQuery}
          />
        </DialogContent>
      </Dialog>
    </SplitView>
  );
}
