import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useIdeas } from "../../hooks/useIdeas";
import { useTasks } from "../../hooks/useTasks";
import { useIdeaTaskPromotion } from "../../hooks/useIdeaTaskPromotion";
import type { Idea, IdeaStage } from "../../types/database";
import { IDEA_STAGES } from "./ideaStages";
import { stageNeedsReadinessReview } from "./ideaResearch";
import { useIdeaMoveInteractions } from "./useIdeaMoveInteractions";
import type { PendingStageMove } from "./IdeaStageReviewDialog";

const UNDO_WINDOW_MS = 6000;
export const MAX_PINNED_IDEAS = 5;

/** The most recent stage move: drives the live announcement and card focus. */
export interface IdeaMoveNotice {
  id: string;
  title: string;
  stage: IdeaStage;
  seq: number;
}

export function useIdeaBoardActions(userId: string | undefined) {
  const { createIdea, updateIdea, deleteIdea, restoreIdea } = useIdeas(userId);
  const { createTask } = useTasks(userId, { owner: false });
  const promotion = useIdeaTaskPromotion(createTask, updateIdea);
  const [updatingIdeaId, setUpdatingIdeaId] = useState<string | null>(null);
  const [ideaToDelete, setIdeaToDelete] = useState<Idea | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [pendingStageMove, setPendingStageMove] =
    useState<PendingStageMove | null>(null);

  const [moveNotice, setMoveNotice] = useState<IdeaMoveNotice | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const moveSeq = useRef(0);
  // One entry per deleted idea so each Undo toast restores its own idea.
  const undoTimeoutsRef = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  useEffect(() => {
    const timeouts = undoTimeoutsRef.current;
    return () => {
      timeouts.forEach((timeout) => clearTimeout(timeout));
      timeouts.clear();
    };
  }, []);

  const showUndoToast = useCallback(
    (idea: Idea, deadline: number) => {
      const remaining = Math.max(deadline - Date.now(), 0);
      if (remaining <= 0) return;
      const timeouts = undoTimeoutsRef.current;
      const expire = (toastId: string | number) => {
        toast.dismiss(toastId);
        timeouts.delete(idea.id);
      };

      const toastId = toast.success("Idea deleted", {
        description: "Undo within 6 seconds to restore it.",
        duration: remaining,
        action: {
          label: "Undo",
          onClick: async () => {
            const existing = timeouts.get(idea.id);
            if (existing) clearTimeout(existing);
            timeouts.delete(idea.id);
            const restored = await restoreIdea(idea);
            // A failed restore is already reported; offer Undo again until
            // the original window closes.
            if (restored) toast.dismiss(toastId);
            else showUndoToast(idea, deadline);
          },
        },
      });

      const previous = timeouts.get(idea.id);
      if (previous) clearTimeout(previous);
      timeouts.set(
        idea.id,
        setTimeout(() => expire(toastId), remaining),
      );
    },
    [restoreIdea],
  );

  const handleDeleteWithUndo = useCallback(
    async (ideaId: string) => {
      const deleted = await deleteIdea(ideaId);
      if (deleted) showUndoToast(deleted, Date.now() + UNDO_WINDOW_MS);
      return deleted !== null;
    },
    [deleteIdea, showUndoToast],
  );

  const commitIdeaStage = async (
    idea: Idea,
    nextStage: IdeaStage,
    reason?: string,
  ) => {
    setUpdatingIdeaId(idea.id);
    try {
      const ok = await updateIdea(
        idea.id,
        { stage: nextStage, ...(reason ? { stage_change_reason: reason } : {}) },
        idea.stage,
      );
      if (ok) {
        moveSeq.current += 1;
        setMoveNotice({
          id: idea.id,
          title: idea.title,
          stage: nextStage,
          seq: moveSeq.current,
        });
        setAnnouncement(`${idea.title || "Untitled"} moved to ${nextStage}`);
      }
      return ok;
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

  const interactions = useIdeaMoveInteractions({
    updateIdea,
    updateIdeaStage,
    setAnnouncement,
  });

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
    moveNotice,
    announcement,
    setAnnouncement,
    ...interactions,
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
