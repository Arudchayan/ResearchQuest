import { useState } from "react";
import type { Idea, IdeaStage } from "../../types/database";
import { IDEA_STAGES } from "./ideaStages";

export interface BulkMoveResult {
  stage: IdeaStage;
  moved: number;
  failed: string[];
}

interface Deps {
  updateIdea: (id: string, updates: Partial<Idea>, oldStage?: IdeaStage) => Promise<boolean>;
  updateIdeaStage: (idea: Idea, stage: IdeaStage) => Promise<void>;
  setAnnouncement: (message: string) => void;
}

/** Drag, keyboard-move and bulk-selection state for the Idea Board. */
export function useIdeaMoveInteractions({
  updateIdea,
  updateIdeaStage,
  setAnnouncement,
}: Deps) {
  // Keyboard "pick up" move: the idea and the stage it would be dropped into.
  const [keyboardMove, setKeyboardMove] = useState<{
    ideaId: string;
    target: IdeaStage;
  } | null>(null);
  const [draggingIdeaId, setDraggingIdeaId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(new Set());
  const [bulkResult, setBulkResult] = useState<BulkMoveResult | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);

  /** Pointer or keyboard drop of one idea onto a stage. */
  const dropIdeaOnStage = async (idea: Idea, stage: IdeaStage) => {
    setDraggingIdeaId(null);
    setKeyboardMove(null);
    if (stage === idea.stage) {
      setAnnouncement(`${idea.title || "Untitled"} is already in ${stage}`);
      return;
    }
    await updateIdeaStage(idea, stage);
  };

  const startKeyboardMove = (idea: Idea) => {
    setKeyboardMove({ ideaId: idea.id, target: idea.stage });
    setAnnouncement(
      `Picked up ${idea.title || "Untitled"} from ${idea.stage}. Use the left and right arrow keys to choose a stage, Enter to drop, Escape to cancel.`,
    );
  };

  const targetKeyboardStage = (idea: Idea, direction: 1 | -1) => {
    setKeyboardMove((current) => {
      if (!current) return current;
      const index = IDEA_STAGES.findIndex(({ id }) => id === current.target);
      const next = IDEA_STAGES[index + direction]?.id ?? current.target;
      setAnnouncement(
        next === idea.stage
          ? `${next}: current stage, nothing would change`
          : `Move to ${next}`,
      );
      return { ideaId: current.ideaId, target: next };
    });
  };

  const cancelKeyboardMove = (idea: Idea) => {
    setKeyboardMove(null);
    setAnnouncement(`Move cancelled. ${idea.title || "Untitled"} stays in ${idea.stage}.`);
  };

  const toggleSelected = (ideaId: string) => {
    setBulkResult(null);
    setSelectedIds((current) => {
      const next = new Set(current);
      if (!next.delete(ideaId)) next.add(ideaId);
      return next;
    });
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
    setBulkResult(null);
  };

  /** Move several ideas; successes stay moved, failures stay selected for retry. */
  const bulkMove = async (ideas: Idea[], stage: IdeaStage) => {
    if (bulkBusy) return;
    setBulkBusy(true);
    setBulkResult(null);
    const failed: Idea[] = [];
    let moved = 0;
    try {
      for (const idea of ideas) {
        if (idea.stage === stage) continue;
        const ok = await updateIdea(
          idea.id,
          { stage },
          idea.stage,
        );
        if (ok) moved += 1;
        else failed.push(idea);
      }
    } finally {
      setBulkBusy(false);
    }
    setSelectedIds(new Set(failed.map(({ id }) => id)));
    setBulkResult({ stage, moved, failed: failed.map((idea) => idea.title || "Untitled") });
    setAnnouncement(
      failed.length === 0
        ? `Moved ${moved} ideas to ${stage}`
        : `Moved ${moved} ideas to ${stage}. ${failed.length} failed and stay selected to retry.`,
    );
  };

  const setPinOrder = (idea: Idea, pinOrder: number | null) =>
    updateIdea(idea.id, { pin_order: pinOrder }, idea.stage);

  return {
    setPinOrder,
    keyboardMove,
    draggingIdeaId,
    setDraggingIdeaId,
    dropIdeaOnStage,
    startKeyboardMove,
    targetKeyboardStage,
    cancelKeyboardMove,
    selectedIds,
    toggleSelected,
    clearSelection,
    bulkMove,
    bulkResult,
    bulkBusy,
  };
}
