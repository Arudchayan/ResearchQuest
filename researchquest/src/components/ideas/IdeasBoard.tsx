import { LibraryLoadOlder } from "../ui/LibraryLoadOlder";
import { useEffect, useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useAppStore } from "../../store/appStore";
import { cn } from "../../lib/utils";
import { consumeComposeIntent } from "../../lib/composeIntent";
import { subscribeSoftNavigation } from "../../lib/softNavigation";
import { useDialogFocusReturn } from "../../hooks/useDialogFocusReturn";
import { SyncErrorNotice } from "../layout/SyncErrorNotice";
import { IdeaBoardLayout } from "./IdeaBoardLayout";
import { IdeaComparison } from "./IdeaComparison";
import { IdeaBulkBar, IdeaPinnedShortlist } from "./IdeaBoardExtras";
import { useTopicsStore } from "../../store/topicsStore";
import { useLibraryPagingStore } from "../../store/libraryPagingStore";
import { useIdeaTopicFilter } from "./useIdeaTopicFilter";
import { FIRST_IDEA_BOARD_PLACE, ideaBoardPlaces, useIdeaBoardRoute } from "./useIdeaBoardRoute";
import { IdeaUnsavedDialog } from "./IdeaUnsavedDialog";
import { useIdeaEditGuard } from "./useIdeaEditGuard";
import {
  IdeaBoardCreateDialog,
  IdeaBoardDeleteDialog,
  IdeaBoardDetails,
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
  exportBoardIdeas,
  filterAndSortIdeas,
  groupIdeasByStage,
  type IdeaSortOption,
} from "./ideaBoardData";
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
  useIdeaBoardRoute();
  const place = ideaBoardPlaces.get(userId) ?? FIRST_IDEA_BOARD_PLACE;
  const guard = useIdeaEditGuard(userId, selectedIdea, setSelectedIdea);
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
    <div className="relative flex h-full overflow-hidden bg-bg-base">
      <div
        className={cn(
          "flex-1 flex flex-col min-w-0",
          selectedIdea && "max-lg:hidden",
        )}
      >
        <PageHeader
          className="bg-bg-surface"
          title="Idea Board"
          description="Track the evolution of your research concepts"
          actions={
            <>
            <IdeaComparison key={userId ?? "anonymous"} owner={userId} selectedIds={actions.selectedIds} ideas={ideas} enabled={view === "board" && !actions.bulkBusy && !selectedIdea} />
            <IdeaBoardHeaderActions
              exportScopes={[
                `Current results: ${countIdeas(exportSets[0])}`,
                `${hasOlderIdeas ? "All loaded active ideas" : "All active ideas"}: ${countIdeas(exportSets[1])}`,
              ]}
              onExport={(format, scope) => exportBoardIdeas(exportSets[scope], format)}
              onCreate={(event) => {
                createFocus.remember(event.currentTarget);
                setIsCreateDialogOpen(true);
              }}
            />
            </>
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
                setSelectedIdea={guard.select}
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
              setSelectedIdea={guard.select}
              actions={actions}
            />
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto">
              {view === "priority" ? (
                <IdeaPriorityList
                  ideas={activeIdeas}
                  searchQuery={searchQuery}
                  setSelectedIdea={guard.select}
                />
              ) : view === "review" ? (
                <IdeaReviewQueue
                  ideas={activeIdeas}
                  today={today}
                  searchQuery={searchQuery}
                  setSelectedIdea={guard.select}
                  actions={actions}
                />
              ) : (
                <IdeaArchivedList
                  ideas={archivedIdeas}
                  searchQuery={searchQuery}
                  setSelectedIdea={guard.select}
                  actions={actions}
                />
              )}
            </div>
          )}
        </div>
        <LibraryLoadOlder table="ideas" />
      </div>
      <IdeaBoardDetails
        selectedIdea={selectedIdea}
        setSelectedIdea={guard.select}
        updateIdea={actions.updateIdea}
        handleDeleteWithUndo={actions.handleDeleteWithUndo}
      />
      <IdeaUnsavedDialog guard={guard} />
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
    </div>
  );
}
