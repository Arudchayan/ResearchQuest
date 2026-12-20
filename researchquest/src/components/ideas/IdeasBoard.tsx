import { LibraryLoadOlder } from "../ui/LibraryLoadOlder";
import { useEffect, useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useAppStore } from "../../store/appStore";
import { cn } from "../../lib/utils";
import { consumeComposeIntent } from "../../lib/composeIntent";
import { subscribeSoftNavigation } from "../../lib/softNavigation";
import { useDialogFocusReturn } from "../../hooks/useDialogFocusReturn";
import { SyncErrorNotice } from "../layout/SyncErrorNotice";
import { IdeaBoardColumn } from "./IdeaBoardColumn";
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
  IdeaReviewQueue,
  type IdeaBoardView,
} from "./IdeaBoardViews";
import { IdeaStageReviewDialog } from "./IdeaStageReviewDialog";
import { buildReviewQueue, isIdeaArchived, localDateISO } from "./ideaResearch";
import { PageHeader } from "../ui/PageHeader";
import {
  buildSearchIndex,
  exportBoardIdeas,
  filterAndSortIdeas,
  groupIdeasByStage,
  type IdeaSortOption,
} from "./ideaBoardData";
import { IDEA_STAGES } from "./ideaStages";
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

  const actions = useIdeaBoardActions(ideas, userId);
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
  const [searchQuery, setSearchQuery] = useState("");
  const [sortOption, setSortOption] = useState<IdeaSortOption>("updated_desc");
  const searchableIdeas = useMemo(() => buildSearchIndex(ideas), [ideas]);
  const filteredIdeas = useMemo(
    () => filterAndSortIdeas(ideas, searchableIdeas, searchQuery, sortOption),
    [ideas, searchableIdeas, searchQuery, sortOption],
  );
  const [view, setView] = useState<IdeaBoardView>("board");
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
  const exportIdeas =
    view === "archived" ? archivedIdeas : view === "review" ? reviewIdeas : activeIdeas;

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
            <IdeaBoardHeaderActions
              onExport={(format) => exportBoardIdeas(exportIdeas, format)}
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
        />
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-4 sm:p-6">
          <SyncErrorNotice error={ideasSyncError} className="mb-4 shrink-0" />
          {view === "board" ? (
            <div className="flex min-h-0 min-w-0 flex-1 gap-4 overflow-x-auto pb-2 sm:gap-6">
              {IDEA_STAGES.map((stage) => (
                <IdeaBoardColumn
                  key={stage.id}
                  stage={stage}
                  stageIdeas={stageBuckets[stage.id]}
                  totalIdeas={activeIdeas.length}
                  showLoading={ideasLoading && ideas.length === 0}
                  hasSyncError={Boolean(ideasSyncError)}
                  searchQuery={searchQuery}
                  setSelectedIdea={setSelectedIdea}
                  actions={actions}
                />
              ))}
            </div>
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto">
              {view === "review" ? (
                <IdeaReviewQueue
                  ideas={activeIdeas}
                  today={today}
                  searchQuery={searchQuery}
                  setSelectedIdea={setSelectedIdea}
                  actions={actions}
                />
              ) : (
                <IdeaArchivedList
                  ideas={archivedIdeas}
                  searchQuery={searchQuery}
                  setSelectedIdea={setSelectedIdea}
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
        setSelectedIdea={setSelectedIdea}
        updateIdea={actions.updateIdea}
        handleDeleteWithUndo={actions.handleDeleteWithUndo}
      />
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
