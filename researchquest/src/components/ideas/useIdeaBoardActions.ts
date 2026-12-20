import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useIdeas } from "../../hooks/useIdeas";
import { useTasks } from "../../hooks/useTasks";
import { useIdeaTaskPromotion } from "../../hooks/useIdeaTaskPromotion";
import type { Idea, IdeaStage } from "../../types/database";
import { IDEA_STAGES } from "./ideaStages";
import { stageNeedsReadinessReview } from "./ideaResearch";
import type { PendingStageMove } from "./IdeaStageReviewDialog";

const UNDO_WINDOW_MS = 6000;

export function useIdeaBoardActions(ideas: Idea[], userId: string | undefined) {
  const { createIdea, updateIdea, deleteIdea, restoreIdea } = useIdeas(userId);
  const { createTask } = useTasks(userId, { owner: false });
  const promotion = useIdeaTaskPromotion(createTask, updateIdea);
  const [updatingIdeaId, setUpdatingIdeaId] = useState<string | null>(null);
  const [ideaToDelete, setIdeaToDelete] = useState<Idea | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [pendingStageMove, setPendingStageMove] =
    useState<PendingStageMove | null>(null);

  const undoTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastDeletedRef = useRef<Idea | null>(null);

  useEffect(() => {
    return () => {
      if (undoTimeoutRef.current) {
        clearTimeout(undoTimeoutRef.current);
      }
    };
  }, []);

  const handleDeleteWithUndo = useCallback(
    async (ideaId: string) => {
      const idea = ideas.find((i) => i.id === ideaId);
      const success = await deleteIdea(ideaId);

      if (success && idea) {
        lastDeletedRef.current = idea;
        if (undoTimeoutRef.current) {
          clearTimeout(undoTimeoutRef.current);
        }

        const toastId = toast.success("Idea deleted", {
          description: "Undo within 6 seconds to restore it.",
          duration: UNDO_WINDOW_MS,
          action: {
            label: "Undo",
            onClick: async () => {
              if (lastDeletedRef.current) {
                await restoreIdea(lastDeletedRef.current);
                lastDeletedRef.current = null;
                if (undoTimeoutRef.current) {
                  clearTimeout(undoTimeoutRef.current);
                  undoTimeoutRef.current = null;
                }
                toast.dismiss(toastId);
              }
            },
          },
        });

        undoTimeoutRef.current = setTimeout(() => {
          lastDeletedRef.current = null;
          toast.dismiss(toastId);
          undoTimeoutRef.current = null;
        }, UNDO_WINDOW_MS);
      }
      return success;
    },
    [deleteIdea, restoreIdea, ideas],
  );

  const commitIdeaStage = async (
    idea: Idea,
    nextStage: IdeaStage,
    reason?: string,
  ) => {
    setUpdatingIdeaId(idea.id);
    try {
      await updateIdea(
        idea.id,
        { stage: nextStage, ...(reason ? { stage_change_reason: reason } : {}) },
        idea.stage,
      );
    } finally {
      setUpdatingIdeaId(null);
    }
  };

  const updateIdeaStage = async (idea: Idea, nextStage: IdeaStage) => {
    if (nextStage === idea.stage || updatingIdeaId) return;
    // Moving into an evidence-backed stage is reviewed first (never blocked).
    if (stageNeedsReadinessReview(idea.stage, nextStage)) {
      setPendingStageMove({ idea, nextStage });
      return;
    }
    await commitIdeaStage(idea, nextStage);
  };

  const confirmStageMove = async (reason: string) => {
    if (!pendingStageMove) return;
    const { idea, nextStage } = pendingStageMove;
    setPendingStageMove(null);
    await commitIdeaStage(idea, nextStage, reason || undefined);
  };

  const archiveIdea = async (idea: Idea) => {
    const ok = await updateIdea(
      idea.id,
      { archived_at: new Date().toISOString() },
      idea.stage,
    );
    if (ok) toast.success("Idea archived", { description: `Restore it from the Archived view. It stays in ${idea.stage}.` });
    return ok;
  };

  const unarchiveIdea = async (idea: Idea) => {
    const ok = await updateIdea(idea.id, { archived_at: null }, idea.stage);
    if (ok) toast.success(`Idea restored to ${idea.stage}`);
    return ok;
  };

  const clearReviewDate = (idea: Idea) =>
    updateIdea(idea.id, { next_review_date: null }, idea.stage);

  const handleStageChange = async (
    event: React.ChangeEvent<HTMLSelectElement>,
    idea: Idea,
  ) => {
    event.stopPropagation();
    const nextStage = IDEA_STAGES.find(
      ({ id }) => id === event.target.value,
    )?.id;
    if (nextStage) await updateIdeaStage(idea, nextStage);
  };

  const handleAdvanceStage = async (event: React.MouseEvent, idea: Idea) => {
    event.stopPropagation();
    const currentIndex = IDEA_STAGES.findIndex(({ id }) => id === idea.stage);
    const nextStage = IDEA_STAGES[currentIndex + 1]?.id;
    if (nextStage) await updateIdeaStage(idea, nextStage);
  };

  const handlePromoteToTask = async (event: React.MouseEvent, idea: Idea) => {
    event.stopPropagation();
    await promotion.promote(idea);
  };

  const confirmDelete = async () => {
    if (!ideaToDelete) return;
    setIsDeleting(true);
    try {
      await handleDeleteWithUndo(ideaToDelete.id);
    } finally {
      setIsDeleting(false);
      setIdeaToDelete(null);
    }
  };

  return {
    updateIdea,
    handleDeleteWithUndo,
    createIdea,
    ideaToDelete,
    setIdeaToDelete,
    isDeleting,
    confirmDelete,
    updatingIdeaId,
    promotingIdeaId: promotion.pendingIdeaId,
    promotedTasksByIdea: promotion.byIdea,
    pendingStageMove,
    cancelStageMove: () => setPendingStageMove(null),
    confirmStageMove,
    archiveIdea,
    unarchiveIdea,
    clearReviewDate,
    handleStageChange,
    handleAdvanceStage,
    handlePromoteToTask,
  };
}

export type IdeaBoardActions = ReturnType<typeof useIdeaBoardActions>;
