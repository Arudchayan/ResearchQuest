import type { Idea, IdeaStage } from "../../types/database";
import { IdeaBoardCard, IdeaBoardColumn } from "./IdeaBoardColumn";
import { IdeaStageJump } from "./IdeaBoardExtras";
import { IDEA_STAGES } from "./ideaStages";
import type { IdeaBoardActions } from "./useIdeaBoardActions";

interface Props {
  layout: "columns" | "list";
  ideas: Idea[];
  activeIdeas: Idea[];
  stageBuckets: Record<IdeaStage, Idea[]>;
  showLoading: boolean;
  hasSyncError: boolean;
  hasFilter: boolean;
  searchQuery: string;
  setSelectedIdea: (idea: Idea) => void;
  actions: IdeaBoardActions;
}

/** The board body: four stage columns, or one compact list with stage badges. */
export function IdeaBoardLayout({
  layout,
  ideas,
  activeIdeas,
  stageBuckets,
  showLoading,
  hasSyncError,
  hasFilter,
  searchQuery,
  setSelectedIdea,
  actions,
}: Props) {
  if (layout === "list") {
    return (
      <ul className="min-h-0 min-w-0 flex-1 space-y-3 overflow-y-auto overflow-x-hidden pb-2">
        {activeIdeas.length === 0 && (
          <li className="text-small text-text-tertiary">
            {hasFilter ? "No matching ideas." : "No ideas yet."}
          </li>
        )}
        {activeIdeas.map((idea) => (
          <li key={idea.id} className="min-w-0">
            <IdeaBoardCard
              idea={idea}
              stage={IDEA_STAGES.find(({ id }) => id === idea.stage) ?? IDEA_STAGES[0]}
              searchQuery={searchQuery}
              setSelectedIdea={setSelectedIdea}
              actions={actions}
              allIdeas={ideas}
              showStage
            />
          </li>
        ))}
      </ul>
    );
  }
  const counts = Object.fromEntries(
    IDEA_STAGES.map(({ id }) => [id, stageBuckets[id].length]),
  ) as Record<IdeaStage, number>;
  return (
    <>
      <IdeaStageJump counts={counts} />
      <div className="flex min-h-0 min-w-0 flex-1 gap-4 overflow-x-auto pb-2 sm:gap-6">
        {IDEA_STAGES.map((stage) => (
          <IdeaBoardColumn
            key={stage.id}
            stage={stage}
            stageIdeas={stageBuckets[stage.id]}
            allIdeas={ideas}
            totalIdeas={activeIdeas.length}
            showLoading={showLoading}
            hasSyncError={hasSyncError}
            searchQuery={searchQuery}
            setSelectedIdea={setSelectedIdea}
            actions={actions}
          />
        ))}
      </div>
    </>
  );
}
