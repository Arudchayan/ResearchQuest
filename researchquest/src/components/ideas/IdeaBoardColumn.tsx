import { useEffect, useRef } from "react";
import { ArrowRight, Lightbulb, ListTodo, Trash2 } from "lucide-react";
import { IdeaMoveHandle, IdeaPinButton } from "./IdeaCardControls";
import type { Idea } from "../../types/database";
import { cn } from "../../lib/utils";
import { highlightMatch } from "../../utils/highlight";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { EmptyState } from "../ui/EmptyState";
import { ListSkeleton } from "../ui/Skeleton";
import { IDEA_STAGES, type IdeaStageDefinition } from "./ideaStages";
import type { IdeaBoardActions } from "./useIdeaBoardActions";

type CardActions = Pick<
  IdeaBoardActions,
  | "setIdeaToDelete"
  | "handleStageChange"
  | "handleAdvanceStage"
  | "handlePromoteToTask"
  | "updatingIdeaId"
  | "promotingIdeaId"
  | "promotedTasksByIdea"
  | "moveNotice"
  | "keyboardMove"
  | "draggingIdeaId"
  | "setDraggingIdeaId"
  | "dropIdeaOnStage"
  | "startKeyboardMove"
  | "targetKeyboardStage"
  | "cancelKeyboardMove"
  | "selectedIds"
  | "toggleSelected"
  | "setPinOrder"
>;

interface CardProps {
  stage: IdeaStageDefinition;
  searchQuery: string;
  setSelectedIdea: (idea: Idea) => void;
  actions: CardActions;
}

interface ColumnProps extends CardProps {
  /** Every idea, used to find the dragged idea and the next free pin slot. */
  allIdeas: Idea[];
  stageIdeas: Idea[];
  totalIdeas: number;
  showLoading: boolean;
  hasSyncError: boolean;
}

export function IdeaBoardColumn({
  stage,
  searchQuery,
  setSelectedIdea,
  actions,
  allIdeas,
  stageIdeas,
  totalIdeas,
  showLoading,
  hasSyncError,
}: ColumnProps) {
  const share = totalIdeas > 0 ? stageIdeas.length / totalIdeas : 0;
  const { draggingIdeaId, keyboardMove, dropIdeaOnStage } = actions;
  const moving = draggingIdeaId ?? keyboardMove?.ideaId ?? null;
  const movingIdea = moving ? allIdeas.find(({ id }) => id === moving) : undefined;
  const sameStage = movingIdea?.stage === stage.id;
  const isKeyboardTarget = keyboardMove?.target === stage.id;

  return (
    <section
      id={`idea-stage-${stage.id}`}
      aria-labelledby={`idea-stage-heading-${stage.id}`}
      onDragOver={(event) => {
        if (!draggingIdeaId) return;
        // Dropping on the idea's own stage is disabled and explained below.
        if (!sameStage) event.preventDefault();
      }}
      onDrop={(event) => {
        if (!movingIdea || sameStage) return;
        event.preventDefault();
        void dropIdeaOnStage(movingIdea, stage.id);
      }}
      className={cn(
        "flex min-h-64 w-80 shrink-0 flex-col overflow-hidden rounded-surface border border-border-subtle bg-bg-elevated lg:h-full",
        stage.edgeClassName,
        isKeyboardTarget && "ring-2 ring-focus",
      )}
    >
      <div className="sticky top-0 z-10 flex flex-col gap-3 rounded-t-surface border-b border-border-subtle bg-bg-surface p-4">
        <h2
          id={`idea-stage-heading-${stage.id}`}
          tabIndex={-1}
          className="flex items-center gap-2 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus"
        >
          <Badge variant={stage.badgeVariant}>{stage.label}</Badge>
          <Badge variant="neutral" aria-label={`${stageIdeas.length} ideas`}>
            <span className="font-mono">{stageIdeas.length}</span>
          </Badge>
        </h2>
        <div
          aria-hidden="true"
          className="h-0.5 w-full overflow-hidden rounded-full bg-border-subtle"
        >
          <div
            className={cn(
              "h-full w-full origin-left transition-transform duration-fast",
              stage.fillClassName,
            )}
            style={{ transform: `scaleX(${share})` }}
          />
        </div>
        {moving && (
          <p className="text-caption text-text-secondary">
            {sameStage
              ? `Already in ${stage.label}: drop on another stage.`
              : `Drop here to move to ${stage.label}.`}
          </p>
        )}
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {showLoading ? (
          <ListSkeleton count={3} itemType="idea" />
        ) : (
          <>
            {stageIdeas.map((idea) => (
              <IdeaBoardCard
                key={idea.id}
                idea={idea}
                stage={stage}
                searchQuery={searchQuery}
                setSelectedIdea={setSelectedIdea}
                actions={actions}
                allIdeas={allIdeas}
              />
            ))}

            {stageIdeas.length === 0 && !hasSyncError && (
              <EmptyState
                icon={<Lightbulb aria-hidden="true" className="h-6 w-6" />}
                title={searchQuery ? "No matches found" : "No ideas yet"}
                description={
                  searchQuery ? "Try a broader search." : stage.description
                }
                className="min-h-64 rounded-surface border-2 border-dashed border-border-subtle p-8"
              />
            )}
          </>
        )}
      </div>
    </section>
  );
}

export function IdeaBoardCard({
  idea,
  stage,
  searchQuery,
  setSelectedIdea,
  actions,
  allIdeas,
  showStage = false,
}: CardProps & { idea: Idea; allIdeas: Idea[]; showStage?: boolean }) {
  const {
    setIdeaToDelete,
    handleStageChange,
    handleAdvanceStage,
    handlePromoteToTask,
    updatingIdeaId,
    promotingIdeaId,
    promotedTasksByIdea,
    moveNotice,
    keyboardMove,
    setDraggingIdeaId,
    selectedIds,
    toggleSelected,
    setPinOrder,
  } = actions;
  const stageSelect = useRef<HTMLSelectElement>(null);
  const handledSeq = useRef(0);
  const isMoving = keyboardMove?.ideaId === idea.id;
  const title = idea.title || "Untitled";

  // After a move the card remounts in its new column: hand focus to its stage
  // control so tabbing continues from the moved card.
  useEffect(() => {
    if (moveNotice?.id !== idea.id || moveNotice.seq === handledSeq.current) return;
    handledSeq.current = moveNotice.seq;
    stageSelect.current?.focus();
  }, [moveNotice, idea.id]);

  return (
    <Card
      draggable
      onDragStart={(event) => {
        event.dataTransfer.setData("text/plain", idea.id);
        event.dataTransfer.effectAllowed = "move";
        setDraggingIdeaId(idea.id);
      }}
      onDragEnd={() => setDraggingIdeaId(null)}
      className={cn(
        "group p-4 transition duration-fast hover:border-border-strong hover:shadow-hover",
        isMoving && "ring-2 ring-focus",
      )}
    >
      <div className="mb-2 flex items-start justify-between gap-2">
        <input
          type="checkbox"
          checked={selectedIds.has(idea.id)}
          onChange={() => toggleSelected(idea.id)}
          aria-label={`Select ${title} for bulk move`}
          className="mt-1 h-4 w-4 shrink-0"
        />
        <h3 className="min-w-0 line-clamp-2 font-medium leading-snug text-text-primary">
          <button
            type="button"
            onClick={() => setSelectedIdea(idea)}
            className="rounded text-left underline-offset-4 hover:underline focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
            aria-label={`Open idea: ${idea.title || "Untitled"}`}
            data-idea-card={idea.id}
          >
            {idea.title ? highlightMatch(idea.title, searchQuery) : "Untitled"}
          </button>
        </h3>
        <IdeaMoveHandle idea={idea} actions={actions} />
        <IdeaPinButton idea={idea} allIdeas={allIdeas} setPinOrder={setPinOrder} />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={(e) => {
            e.stopPropagation();
            setIdeaToDelete(idea);
          }}
          onKeyDown={(event) => event.stopPropagation()}
          aria-label={`Delete ${idea.title}`}
          className="shrink-0 text-text-tertiary hover:bg-destructive-bg hover:text-destructive md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100"
        >
          <Trash2 aria-hidden="true" />
        </Button>
      </div>

      <p className="mb-3 line-clamp-3 text-small text-text-secondary">
        {idea.description
          ? highlightMatch(idea.description, searchQuery)
          : "No description provided..."}
      </p>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-2">
        <label
          htmlFor={`idea-stage-select-${idea.id}`}
          className="text-caption text-text-tertiary"
        >
          Stage
        </label>
        {showStage && <Badge variant={stage.badgeVariant}>{stage.label}</Badge>}
        <select
          ref={stageSelect}
          id={`idea-stage-select-${idea.id}`}
          value={idea.stage}
          onChange={(event) => void handleStageChange(event, idea)}
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
          disabled={updatingIdeaId === idea.id}
          aria-label={`Change stage for ${idea.title || "untitled idea"}`}
          className={cn(
            "min-h-11 min-w-0 flex-1 cursor-pointer rounded-control border px-2 py-1 text-small font-semibold transition-colors focus:outline-hidden focus:ring-2 focus:ring-focus disabled:cursor-not-allowed disabled:opacity-60 md:min-h-0 md:flex-none",
            stage.selectClassName,
          )}
        >
          {IDEA_STAGES.map((stageOption) => (
            <option key={stageOption.id} value={stageOption.id}>
              {stageOption.label}
            </option>
          ))}
        </select>
        {stage.id !== "Mature" && (
          <Button
            type="button"
            variant="link"
            size="sm"
            onClick={(event) => void handleAdvanceStage(event, idea)}
            disabled={updatingIdeaId === idea.id}
            aria-label="Advance idea to next stage"
            className="shrink-0 px-2 text-caption font-semibold"
          >
            Advance <ArrowRight aria-hidden="true" className="h-3 w-3" />
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={(event) => void handlePromoteToTask(event, idea)}
          disabled={promotingIdeaId !== null}
          className="shrink-0"
        >
          <ListTodo aria-hidden="true" className="h-3 w-3" />
          {promotedTasksByIdea.has(idea.id) ? "Open task" : "Promote to task"}
        </Button>
      </div>
    </Card>
  );
}
