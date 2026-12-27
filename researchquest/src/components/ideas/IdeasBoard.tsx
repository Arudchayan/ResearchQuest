import { LibraryLoadOlder } from "../ui/LibraryLoadOlder";
import { useEffect, useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useAppStore } from "../../store/appStore";
import { consumeComposeIntent } from "../../lib/composeIntent";
import { subscribeSoftNavigation } from "../../lib/softNavigation";
import { useDialogFocusReturn } from "../../hooks/useDialogFocusReturn";
import { SyncErrorNotice } from "../layout/SyncErrorNotice";
import { IdeaBoardLayout } from "./IdeaBoardLayout";
import { IdeaBulkBar, IdeaPinnedShortlist } from "./IdeaBoardExtras";
import { useTopicsStore } from "../../store/topicsStore";
import { useLibraryPagingStore } from "../../store/libraryPagingStore";
import { useIdeaTopicFilter } from "./useIdeaTopicFilter";
import { FIRST_IDEA_BOARD_PLACE, ideaBoardPlaces } from "./useIdeaBoardRoute";
import { IdeaInspector } from "./IdeaInspector";
import { useRecordRoute } from "../../hooks/useRecordRoute";
import { useUndoDelete } from "../../hooks/useUndoDelete";
import { SplitView } from "../ui/SplitView";
import type { Idea } from "../../types/database";
import {
  IdeaBoardCreateDialog,
  IdeaBoardDeleteDialog,
} from "./IdeaBoardDialogs";
import {
  IdeaBoardFilters,
  IdeaBoardHeaderActions,
  IdeaBoardViewTabs,
} from "./IdeaBoardToolbar";
import {
  IdeaArchivedList,
  IdeaPriorityList,
  IdeaReviewQueue,
  type IdeaBoardView,
} from "./IdeaBoardViews";
import { IdeaStageReviewDialog } from "./IdeaStageReviewDialog";
import { buildReviewQueue, isIdeaArchived, localDateISO } from "./ideaResearch";
import { PageHeader } from "../ui/PageHeader";
import { RouteUnavailableBanner } from "../ui/RouteUnavailable";
import {
  buildSearchIndex,
  filterAndSortIdeas,
  groupIdeasByStage,
  type IdeaSortOption,
} from "./ideaBoardData";
import { exportIdeas } from "../../utils/ideaExport";
import { useIdeaBoardActions } from "./useIdeaBoardActions";

export function IdeasBoard() {
  // ⚡ PERFORMANCE OPTIMIZATION:
  // Using useShallow to prevent unnecessary re-renders of the entire IdeasBoard
  // when unrelated properties in the global appStore change.
  const {
    ideas,
    selectedIdea,
    setSelectedIdea,
    ideasLoading,
    userId,
    ideasSyncError,
  } = useAppStore(
    useShallow((state) => ({
      ideas: state.ideas,
      selectedIdea: state.selectedIdea,
      setSelectedIdea: state.setSelectedIdea,
      ideasLoading: state.ideasLoading,
      userId: state.user?.id,
      ideasSyncError: state.dataSyncErrors?.ideas ?? null,
    })),
  );

  const actions = useIdeaBoardActions(userId);
  const place = ideaBoardPlaces.get(userId) ?? FIRST_IDEA_BOARD_PLACE;
  const { open, close } = useRecordRoute("ideas", selectedIdea, setSelectedIdea);
  const { handleDeleteWithUndo } = useUndoDelete(
    async (idea: Idea) => (await actions.deleteIdea(idea.id)) !== null,
    (idea: Idea) => actions.restoreIdea(idea),
    { entityLabel: "Idea" },
  );
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const createFocus = useDialogFocusReturn();
  const { remember: rememberCreateOpener } = createFocus;
  useEffect(() => {
    const openRequestedComposer = () => {
      if (!consumeComposeIntent()) return;
      rememberCreateOpener(null);
      setIsCreateDialogOpen(true);
    };
    openRequestedComposer();
    const unsubscribe = subscribeSoftNavigation(openRequestedComposer);
    window.addEventListener("popstate", openRequestedComposer);
    return () => {
      unsubscribe();
      window.removeEventListener("popstate", openRequestedComposer);
    };
  }, [rememberCreateOpener]);
  const [searchQuery, setSearchQuery] = useState(place.searchQuery);
  const [sortOption, setSortOption] = useState<IdeaSortOption>(place.sortOption);
  const searchableIdeas = useMemo(() => buildSearchIndex(ideas), [ideas]);
  const [topicId, setTopicId] = useState(place.topicId);
  const [layout, setLayout] = useState<"columns" | "list">(place.layout);
  const topics = useTopicsStore((state) => state.topics);
  const topicIdeaIds = useIdeaTopicFilter(userId, topicId, selectedIdea);
  const filteredIdeas = useMemo(
    () => filterAndSortIdeas(ideas, searchableIdeas, searchQuery, sortOption, topicIdeaIds),
    [ideas, searchableIdeas, searchQuery, sortOption, topicIdeaIds],
  );
  const [view, setView] = useState<IdeaBoardView>(place.view);
  useEffect(() => {
    ideaBoardPlaces.set(userId, { searchQuery, sortOption, topicId, layout, view });
  }, [userId, searchQuery, sortOption, topicId, layout, view]);
  const activeIdeas = useMemo(
    () => filteredIdeas.filter((idea) => !isIdeaArchived(idea)),
    [filteredIdeas],
  );
  const archivedIdeas = useMemo(
    () => filteredIdeas.filter(isIdeaArchived),
    [filteredIdeas],
  );
  const stageBuckets = useMemo(
    () => groupIdeasByStage(activeIdeas),
    [activeIdeas],
  );
  const today = localDateISO();
  const reviewQueue = buildReviewQueue(ideas, today);
  const reviewIdeas = useMemo(
    () => activeIdeas.filter((idea) => Boolean(idea.next_review_date)),
    [activeIdeas],
  );
  const selectedIdeas = useMemo(
    () => ideas.filter((idea) => actions.selectedIds.has(idea.id)),
    [ideas, actions.selectedIds],
  );
  // "Current results" is whatever this view shows; "all" ignores search and topic.
  const exportSets = [
    view === "archived" ? archivedIdeas : view === "review" ? reviewIdeas : activeIdeas,
    ideas.filter((idea) => !isIdeaArchived(idea)),
  ];
  const countIdeas = ({ length }: unknown[]) => `${length} ${length === 1 ? "idea" : "ideas"}`;
  const hasOlderIdeas = useLibraryPagingStore(
    (state) => state.pages.ideas?.done === false,
  );

  return (
    <SplitView
      instead
      inspector={selectedIdea && <IdeaInspector idea={selectedIdea} onClose={close} onDelete={handleDeleteWithUndo} />}
    >
        <PageHeader
          className="bg-bg-surface"
          title="Idea Board"
          description="Track the evolution of your research concepts"
          actions={
            <IdeaBoardHeaderActions
              exportScopes={[
                `Current results: ${countIdeas(exportSets[0])}`,
                `${hasOlderIdeas ? "All loaded active ideas" : "All active ideas"}: ${countIdeas(exportSets[1])}`,
              ]}
              onExport={(format, scope) => exportIdeas(exportSets[scope], format)}
              onCreate={(event) => {
                createFocus.remember(event.currentTarget);
                setIsCreateDialogOpen(true);
              }}
            />
          }
        />
        <IdeaBoardViewTabs
          view={view}
          setView={setView}
          counts={{
            review: reviewQueue.due.length,
            archived: ideas.filter(isIdeaArchived).length,
          }}
        />
        <IdeaBoardFilters
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          sortOption={sortOption}
          setSortOption={setSortOption}
          topics={topics}
          topicId={topicId}
          setTopicId={setTopicId}
          layout={view === "board" ? layout : undefined}
          setLayout={setLayout}
        />
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-4 sm:p-6">
          <SyncErrorNotice error={ideasSyncError} resource="ideas" className="mb-4 shrink-0" />
          <RouteUnavailableBanner resource="ideas" hasSelection={Boolean(selectedIdea)} />
          <div role="status" aria-live="polite" aria-label="Idea board announcements" className="sr-only">
            {actions.announcement}
          </div>
          {view === "board" && (
            <>
              <IdeaPinnedShortlist
                ideas={ideas}
                setSelectedIdea={open}
                setPinOrder={actions.setPinOrder}
              />
              <IdeaBulkBar selected={selectedIdeas} actions={actions} />
            </>
          )}
          {view === "board" ? (
            <IdeaBoardLayout
              layout={layout}
              ideas={ideas}
              activeIdeas={activeIdeas}
              stageBuckets={stageBuckets}
              showLoading={ideasLoading && ideas.length === 0}
              hasSyncError={Boolean(ideasSyncError)}
              hasFilter={Boolean(searchQuery || topicId)}
              searchQuery={searchQuery}
              setSelectedIdea={open}
              actions={actions}
            />
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto">
              {view === "priority" ? (
                <IdeaPriorityList
                  ideas={activeIdeas}
                  searchQuery={searchQuery}
                  setSelectedIdea={open}
                />
              ) : view === "review" ? (
                <IdeaReviewQueue
                  ideas={activeIdeas}
                  today={today}
                  searchQuery={searchQuery}
                  setSelectedIdea={open}
                  actions={actions}
                />
              ) : (
                <IdeaArchivedList
                  ideas={archivedIdeas}
                  searchQuery={searchQuery}
                  setSelectedIdea={open}
                  actions={actions}
                />
              )}
            </div>
          )}
        </div>
        <LibraryLoadOlder table="ideas" />
      <IdeaBoardCreateDialog
        isCreateDialogOpen={isCreateDialogOpen}
        setIsCreateDialogOpen={setIsCreateDialogOpen}
        onCloseAutoFocus={createFocus.restore}
        createIdea={actions.createIdea}
      />
      <IdeaStageReviewDialog
        move={actions.pendingStageMove}
        onCancel={actions.cancelStageMove}
        onConfirm={(reason) => void actions.confirmStageMove(reason)}
      />
      <IdeaBoardDeleteDialog
        ideaToDelete={actions.ideaToDelete}
        setIdeaToDelete={actions.setIdeaToDelete}
        isDeleting={actions.isDeleting}
        confirmDelete={actions.confirmDelete}
      />
    </SplitView>
  );
}
