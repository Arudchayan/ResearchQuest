import { GripVertical, Pin } from "lucide-react";
import { toast } from "sonner";
import type { Idea } from "../../types/database";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { MAX_PINNED_IDEAS, type IdeaBoardActions } from "./useIdeaBoardActions";

type MoveActions = Pick<
  IdeaBoardActions,
  | "keyboardMove"
  | "startKeyboardMove"
  | "targetKeyboardStage"
  | "cancelKeyboardMove"
  | "dropIdeaOnStage"
>;

/** Keyboard equivalent of dragging a card: pick up, arrow to a stage, drop or Escape. */
export function IdeaMoveHandle({ idea, actions }: { idea: Idea; actions: MoveActions }) {
  const { keyboardMove, startKeyboardMove, targetKeyboardStage, cancelKeyboardMove, dropIdeaOnStage } = actions;
  const isMoving = keyboardMove?.ideaId === idea.id;
  const title = idea.title || "Untitled";
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={`${isMoving ? "Drop" : "Pick up"} ${title} to move it between stages`}
      aria-pressed={isMoving}
      title="Drag to a stage, or press Enter to pick up and use the arrow keys"
      onClick={() =>
        isMoving && keyboardMove
          ? void dropIdeaOnStage(idea, keyboardMove.target)
          : startKeyboardMove(idea)
      }
      onBlur={() => isMoving && cancelKeyboardMove(idea)}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (!isMoving) return;
        if (event.key === "ArrowRight" || event.key === "ArrowDown") {
          event.preventDefault();
          targetKeyboardStage(idea, 1);
        } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
          event.preventDefault();
          targetKeyboardStage(idea, -1);
        } else if (event.key === "Escape") {
          event.preventDefault();
          cancelKeyboardMove(idea);
        }
      }}
      className="shrink-0 cursor-grab text-text-tertiary"
    >
      <GripVertical aria-hidden="true" />
    </Button>
  );
}

export function IdeaPinButton({
  idea,
  allIdeas,
  setPinOrder,
}: {
  idea: Idea;
  allIdeas: Idea[];
  setPinOrder: IdeaBoardActions["setPinOrder"];
}) {
  const isPinned = typeof idea.pin_order === "number";
  const toggle = () => {
    if (isPinned) return void setPinOrder(idea, null);
    const pinned = allIdeas.filter((other) => typeof other.pin_order === "number");
    if (pinned.length >= MAX_PINNED_IDEAS) {
      toast.error(`Pin up to ${MAX_PINNED_IDEAS} ideas. Unpin one first.`);
      return;
    }
    const next = pinned.reduce((max, other) => Math.max(max, (other.pin_order as number) + 1), 0);
    void setPinOrder(idea, next);
  };
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-pressed={isPinned}
      aria-label={`${isPinned ? "Unpin" : "Pin"} ${idea.title || "Untitled"}`}
      onClick={toggle}
      className={cn("shrink-0 text-text-tertiary", isPinned && "text-primary-500")}
    >
      <Pin aria-hidden="true" />
    </Button>
  );
}
