import { useEffect, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";

import { useIdeas } from "../../hooks/useIdeas";
import { useIdeaTaskPromotion } from "../../hooks/useIdeaTaskPromotion";
import { useRecordCount } from "../../hooks/useRecordCount";
import { useRecordRoute } from "../../hooks/useRecordRoute";
import { useTasks } from "../../hooks/useTasks";
import { useUndoDelete } from "../../hooks/useUndoDelete";
import { consumeComposeIntent } from "../../lib/composeIntent";
import { beforeRemoval, focusRecord } from "../../lib/recordFocus";
import { pathForView, subscribeSoftNavigation } from "../../lib/softNavigation";
import { useAppStore } from "../../store/appStore";
import { useHasOlder } from "../../store/libraryPagingStore";
import type { Idea, IdeaStage } from "../../types/database";
import { exportIdeas } from "../../utils/ideaExport";
import { SyncErrorNotice } from "../layout/SyncErrorNotice";
import { Button } from "../ui/button";
import { ExportMenuItems } from "../ui/CollectionExportMenu";
import { EmptyState } from "../ui/EmptyState";
import { LibraryLoadOlder } from "../ui/LibraryLoadOlder";
import { MenuItem, MenuSeparator, MenuSub } from "../ui/Menu";
import { RefreshMenuItem } from "../ui/RefreshMenuItem";
import { RouteUnavailableBanner } from "../ui/RouteUnavailable";
import { RowList, RowListSkeleton } from "../ui/RowList";
import { ScrollPane, SplitView } from "../ui/SplitView";
import { FilterField, Toolbar } from "../ui/Toolbar";
import { ViewHeader } from "../ui/ViewHeader";
import { IdeaBoard } from "./IdeaBoard";
import { IdeaCaptureDialog } from "./IdeaCaptureDialog";
import { IDEA_SORTS } from "./ideaFilters";
import { IdeaFilterFields, LayoutChoice } from "./IdeaFilterFields";
import { IdeaInspector } from "./IdeaInspector";
import { ideaPins } from "./ideaPins";
import { isIdeaArchived } from "./ideaResearch";
import { IdeaRow } from "./IdeaRow";
import { IdeaRowMenu, type IdeaRowActions } from "./IdeaRowMenu";
import { IdeaSelectionBar } from "./IdeaSelectionBar";
import { IDEA_STAGES } from "./ideaStages";
import { useIdeaList, type IdeaList } from "./useIdeaList";
import { useStageMove } from "./useStageMove";

const countIdeas = ({ length }: unknown[]) => `${length} ${length === 1 ? "idea" : "ideas"}`;

function IdeaToolbar({ list, inputRef }: { list: IdeaList; inputRef: Ref<HTMLInputElement> }) {
  const choice = <LayoutChoice value={list.layout} onChange={list.setLayout} />;
  return (
    <Toolbar
      noun="ideas"
      search={{ value: list.searchInput, onChange: list.setSearchInput, placeholder: "Search ideas and descriptions", inputRef }}
      filters={(
        <>
          {/* On a phone it goes where the order goes. */}
          <FilterField label="Layout" className="md:hidden">{choice}</FilterField>
          <IdeaFilterFields value={list.filters} onChange={list.setFilters} topics={list.topics} />
        </>
      )}
      active={list.active}
      onClearFilters={list.clearFilters}
      sort={{ value: list.sort, onChange: list.setSort, options: IDEA_SORTS }}
    >
      <div className="max-md:hidden">{choice}</div>
    </Toolbar>
  );
}

/** What stands in for the rows when there are none to show. */
function NoIdeas({ narrowed, onClear, onNew }: { narrowed: boolean; onClear: () => void; onNew: () => void }) {
  return narrowed ? (
    <EmptyState
      title="No ideas match"
      description="Try other words, or take a filter away."
      action={<Button type="button" variant="outline" onClick={onClear}>Clear search and filters</Button>}
    />
  ) : (
    <EmptyState
      title="No ideas yet"
      description="An idea is a statement you want to test. Write one down, then collect the papers and notes that support or challenge it."
      action={<Button type="button" onClick={onNew}>New idea</Button>}
    />
  );
}

/** Opens the dialog for a new idea, also when an address asks for one. */
function useCapture() {
  const [capturing, setCapturing] = useState(false);
  useEffect(() => {
    const asked = () => { if (consumeComposeIntent()) setCapturing(true); };
    asked();
    const unsubscribe = subscribeSoftNavigation(asked);
    window.addEventListener("popstate", asked);
    return () => {
      unsubscribe();
      window.removeEventListener("popstate", asked);
    };
  }, []);
  /** The idea the dialog closed on, which gets the focus instead of the button that opened it. */
  const landedOn = useRef<string | null>(null);
  return {
    capture: () => setCapturing(true),
    dialog: {
      isOpen: capturing,
      onClose: () => setCapturing(false),
      onCreated: (idea: Idea) => {
        landedOn.current = idea.id;
        setCapturing(false);
      },
      onCloseAutoFocus: (event: Event) => {
        if (!landedOn.current) return;
        event.preventDefault();
        focusRecord(landedOn.current);
        landedOn.current = null;
      },
    },
  };
}

/** What a row's menu does, and what is said about it. */
function useRowActions(ideas: Idea[], userId: string | undefined, crud: ReturnType<typeof useIdeas>, onDelete: (idea: Idea) => void) {
  const { updateIdea } = crud;
  const { createTask } = useTasks(userId);
  const { byIdea, promote } = useIdeaTaskPromotion(createTask, updateIdea);
  const stage = useStageMove(updateIdea);
  const [said, setSaid] = useState("");
  const setArchived = (idea: Idea, archived: boolean) =>
    updateIdea(idea.id, { archived_at: archived ? new Date().toISOString() : null }, idea.stage);

  const actions: IdeaRowActions = {
    pins: ideaPins(ideas, updateIdea),
    onMove: (idea: Idea, to: IdeaStage) => void stage.move(idea, to).then((moved) => {
      if (!moved) return;
      setSaid(`${idea.title || "Untitled"} moved to ${to}`);
      // In another column, or under another heading, it is a new row.
      focusRecord(idea.id);
    }),
    hasTask: (idea) => byIdea.has(idea.id),
    onTask: (idea) => void promote(idea),
    onArchive: (idea) => {
      const archived = isIdeaArchived(idea);
      const settle = beforeRemoval(idea.id);
      void setArchived(idea, !archived).then((ok) => {
        if (!ok) return;
        settle();
        toast.success(archived ? "Idea restored" : "Idea archived", { action: { label: "Undo", onClick: () => void setArchived(idea, archived) } });
      });
    },
    onDelete,
  };
  return { actions, said, dialog: stage.dialog };
}

/** Which ideas are picked, by id, so that searching or sorting keeps them. Null while selection mode is off. */
function usePicking(ideas: Idea[], { shown, compare }: IdeaList) {
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  return {
    picked,
    setPicked,
    ideas: useMemo(() => (picked ? ideas.filter(({ id }) => picked.has(id)).sort(compare) : []), [ideas, picked, compare]),
    start: () => {
      setPicked(new Set());
      if (shown[0]) focusRecord(shown[0].id);
    },
    stop: () => {
      const row = document.activeElement?.closest<HTMLElement>("[data-row-key]")?.dataset["rowKey"];
      setPicked(null);
      focusRecord(row ?? shown.find(({ id }) => picked?.has(id))?.id ?? shown[0]?.id ?? "");
    },
    pick: ({ id }: Idea) => setPicked((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    }),
  };
}

export function IdeasView() {
  const { ideas, loading, selected, setSelected, userId, syncError } = useAppStore(
    useShallow((state) => ({
      ideas: state.ideas,
      loading: state.ideasLoading,
      selected: state.selectedIdea,
      setSelected: state.setSelectedIdea,
      userId: state.user?.id,
      syncError: state.dataSyncErrors?.ideas ?? null,
    })),
  );
  const crud = useIdeas(userId);
  const list = useIdeaList(ideas, userId, selected);
  const { shown, layout } = list;
  const active = useMemo(() => ideas.filter((idea) => !isIdeaArchived(idea)), [ideas]);
  const count = useRecordCount("ideas", active.length);
  const partial = useHasOlder("ideas");
  const searchRef = useRef<HTMLInputElement>(null);
  const { open, close } = useRecordRoute("ideas", selected, setSelected);
  const { capture, dialog: captureDialog } = useCapture();
  const picking = usePicking(ideas, list);
  const { picked } = picking;
  const { handleDeleteWithUndo } = useUndoDelete(
    async (idea: Idea) => (await crud.deleteIdea(idea.id)) !== null,
    (idea: Idea) => crud.restoreIdea(idea),
    { entityLabel: "Idea" },
  );
  const { actions, said, dialog: stageDialog } = useRowActions(ideas, userId, crud, (idea) => void handleDeleteWithUndo(idea));

  const row = (idea: Idea) => (
    <IdeaRow
      idea={idea}
      query={list.query}
      sort={list.sort}
      onBoard={layout === "board"}
      href={layout === "board" ? pathForView("ideas", idea.id) : undefined}
      selected={idea.id === selected?.id}
      menu={<IdeaRowMenu idea={idea} actions={actions} />}
      picked={picked?.has(idea.id)}
      onOpen={open}
      onPick={picking.pick}
    />
  );

  const more: ReactNode = (
    <>
      <MenuItem
        disabled={ideas.length === 0}
        onSelect={() => {
          if (selected) close();
          picking.start();
        }}
      >
        Select ideas
      </MenuItem>
      <MenuSub label="Export">
        <ExportMenuItems
          scopes={[`Current results: ${countIdeas(shown)}`, `${partial ? "All loaded active ideas" : "All active ideas"}: ${countIdeas(active)}`]}
          onExport={(format, scope) => exportIdeas(scope === 0 ? shown : active, format)}
        />
      </MenuSub>
      <MenuSeparator />
      <RefreshMenuItem resource="ideas" />
    </>
  );

  return (
    <SplitView
      focus="record"
      instead={layout === "board"}
      inspector={selected && <IdeaInspector idea={selected} onClose={close} onDelete={handleDeleteWithUndo} />}
    >
      <ViewHeader
        title="Ideas"
        count={count}
        matches={list.narrowed ? shown.length : undefined}
        countLabel="ideas"
        more={picked ? undefined : more}
        action={picked ? (
          <Button key="done" type="button" variant="outline" onClick={picking.stop}>Done</Button>
        ) : (
          <Button key="new" type="button" onClick={capture}>New idea</Button>
        )}
      />
      <IdeaToolbar list={list} inputRef={searchRef} />
      <p role="status" className="sr-only">{said}</p>
      <SyncErrorNotice error={syncError} className="mx-4 my-2 md:mx-6" />
      <RouteUnavailableBanner resource="ideas" hasSelection={Boolean(selected)} className="mx-4 my-2 md:mx-6" />
      <div
        className="flex min-h-0 flex-1 flex-col"
        onKeyDown={(event) => {
          if (!picked || event.key !== "Escape" || event.defaultPrevented) return;
          event.preventDefault();
          picking.stop();
        }}
      >
        {shown.length > 0 && layout === "board" ? (
          <>
            <IdeaBoard
              ideas={shown}
              stages={list.filters.stage === "all" ? IDEA_STAGES : [list.filters.stage]}
              onMove={actions.onMove}
              canMove={!picked}
            >
              {row}
            </IdeaBoard>
            <LibraryLoadOlder table="ideas" />
          </>
        ) : (
          <ScrollPane>
            {loading && ideas.length === 0 ? (
              <RowListSkeleton label="Loading ideas" />
            ) : shown.length > 0 ? (
              <RowList
                label="Ideas"
                margins="wide"
                items={shown}
                getKey={(idea) => idea.id}
                selectedKey={selected?.id}
                heading={(_, index) => list.headings.get(index)}
              >
                {row}
              </RowList>
            ) : !syncError && (
              <NoIdeas
                narrowed={list.narrowed}
                onNew={capture}
                onClear={() => {
                  list.setSearchInput("");
                  list.clearFilters();
                  searchRef.current?.focus();
                }}
              />
            )}
            <LibraryLoadOlder table="ideas" />
          </ScrollPane>
        )}
      </div>
      {picked && (
        <IdeaSelectionBar
          selected={picking.ideas}
          shown={shown}
          onSelectionChange={picking.setPicked}
          onExport={(format) => exportIdeas(picking.ideas, format)}
          onUpdate={crud.updateIdea}
        />
      )}
      <IdeaCaptureDialog {...captureDialog} onCreate={crud.createIdea} />
      {stageDialog}
    </SplitView>
  );
}
