import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useIdeas } from "../../hooks/useIdeas";
import { useTasks } from "../../hooks/useTasks";
import type { Idea, IdeaStage } from "../../types/database";
import { IDEA_STAGES } from "./ideaStages";

const UNDO_WINDOW_MS = 6000;

export function useIdeaBoardActions(ideas: Idea[], userId: string | undefined) {
  const { createIdea, updateIdea, deleteIdea, restoreIdea } = useIdeas(userId);
  const { createTask } = useTasks(userId, { owner: false });
  const [updatingIdeaId, setUpdatingIdeaId] = useState<string | null>(null);
  const [promotingIdeaId, setPromotingIdeaId] = useState<string | null>(null);
  const [ideaToDelete, setIdeaToDelete] = useState<Idea | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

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

  const updateIdeaStage = async (idea: Idea, nextStage: IdeaStage) => {
    if (nextStage === idea.stage || updatingIdeaId) return;

    setUpdatingIdeaId(idea.id);
    try {
      await updateIdea(idea.id, { stage: nextStage }, idea.stage);
    } finally {
      setUpdatingIdeaId(null);
    }
  };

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
    if (promotingIdeaId) return;

    setPromotingIdeaId(idea.id);
    try {
      const task = await createTask({
        title: idea.title,
        ...(idea.description
          ? { description: idea.description.slice(0, 1000) }
          : {}),
        priority: "medium",
        category: "Research",
        completed: false,
      });

      if (!task) {
        toast.error("Failed to create task");
        return;
      }

      if (idea.stage !== "Mature") {
        const currentIndex = IDEA_STAGES.findIndex(
          ({ id }) => id === idea.stage,
        );
        const nextStage = IDEA_STAGES[currentIndex + 1]?.id;
        if (nextStage) {
          await updateIdea(idea.id, { stage: nextStage }, idea.stage);
        }
      }
    } finally {
      setPromotingIdeaId(null);
    }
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
    promotingIdeaId,
    handleStageChange,
    handleAdvanceStage,
    handlePromoteToTask,
  };
}

export type IdeaBoardActions = ReturnType<typeof useIdeaBoardActions>;
