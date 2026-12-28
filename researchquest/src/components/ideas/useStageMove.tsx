import { useState, type ReactNode } from "react";

import type { useIdeas } from "../../hooks/useIdeas";
import type { Idea, IdeaStage } from "../../types/database";
import { stageNeedsReadinessReview } from "./ideaResearch";
import { IdeaStageReviewDialog, type PendingStageMove } from "./IdeaStageReviewDialog";

interface StageMove {
  /** Resolves to false when the idea stays where it is. */
  move: (idea: Idea, stage: IdeaStage) => Promise<boolean>;
  /** Render it anywhere. */
  dialog: ReactNode;
}

/** Changes the stage of an idea, after a look at the evidence when the new stage claims to have it. */
export function useStageMove(updateIdea: ReturnType<typeof useIdeas>["updateIdea"]): StageMove {
  const [asking, setAsking] = useState<(PendingStageMove & { answer: (reason: string | null) => void }) | null>(null);

  const move = async (idea: Idea, stage: IdeaStage) => {
    if (stage === idea.stage) return false;
    let reason: string | null = "";
    if (stageNeedsReadinessReview(idea.stage, stage)) {
      reason = await new Promise<string | null>((answer) => setAsking({ idea, nextStage: stage, answer }));
      setAsking(null);
      if (reason === null) return false;
    }
    return updateIdea(idea.id, { stage, ...(reason && { stage_change_reason: reason }) }, idea.stage);
  };

  return {
    move,
    dialog: <IdeaStageReviewDialog move={asking} onCancel={() => asking?.answer(null)} onConfirm={(reason) => asking?.answer(reason)} />,
  };
}
