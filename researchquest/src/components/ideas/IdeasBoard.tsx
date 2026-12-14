import { LibraryLoadOlder } from "../ui/LibraryLoadOlder";
import { useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useAppStore } from "../../store/appStore";
import { cn } from "../../lib/utils";
import { SyncErrorNotice } from "../layout/SyncErrorNotice";
import { IdeaBoardColumn } from "./IdeaBoardColumn";
import {
  IdeaBoardCreateDialog,
  IdeaBoardDeleteDialog,
  IdeaBoardDetails,
} from "./IdeaBoardDialogs";
import { IdeaBoardFilters, IdeaBoardHeaderActions } from "./IdeaBoardToolbar";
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
  const [searchQuery, setSearchQuery] = useState("");
  const [sortOption, setSortOption] = useState<IdeaSortOption>("updated_desc");
  const searchableIdeas = useMemo(() => buildSearchIndex(ideas), [ideas]);
  const filteredIdeas = useMemo(
    () => filterAndSortIdeas(ideas, searchableIdeas, searchQuery, sortOption),
    [ideas, searchableIdeas, searchQuery, sortOption],
  );
  const stageBuckets = useMemo(
    () => groupIdeasByStage(filteredIdeas),
    [filteredIdeas],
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
            <IdeaBoardHeaderActions
              onExport={(format) => exportBoardIdeas(filteredIdeas, format)}
              onCreate={() => setIsCreateDialogOpen(true)}
            />
          }
        />
        <IdeaBoardFilters
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          sortOption={sortOption}
          setSortOption={setSortOption}
        />
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-4 sm:p-6">
          <SyncErrorNotice error={ideasSyncError} className="mb-4 shrink-0" />
          <div className="flex min-h-0 min-w-0 flex-1 gap-4 overflow-x-auto pb-2 sm:gap-6">
            {IDEA_STAGES.map((stage) => (
              <IdeaBoardColumn
                key={stage.id}
                stage={stage}
                stageIdeas={stageBuckets[stage.id]}
                totalIdeas={filteredIdeas.length}
                showLoading={ideasLoading && ideas.length === 0}
                hasSyncError={Boolean(ideasSyncError)}
                searchQuery={searchQuery}
                setSelectedIdea={setSelectedIdea}
                actions={actions}
              />
            ))}
          </div>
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
        createIdea={actions.createIdea}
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
