import { useMemo, useState, type ReactElement } from "react";

import { cn } from "@/lib/utils";
import type { Idea, IdeaStage } from "../../types/database";
import { RowList } from "../ui/RowList";
import { ScrollPane } from "../ui/SplitView";
import { StageLabel } from "../ui/StatusLabel";

/**
 * The ideas in a column for each stage. An idea moves by dragging it, or by
 * "Move to" in its menu, which is the way for a keyboard and a finger.
 */
export function IdeaBoard({ ideas, stages, onMove, canMove, children }: {
  ideas: readonly Idea[];
  stages: readonly IdeaStage[];
  onMove: (idea: Idea, stage: IdeaStage) => void;
  canMove: boolean;
  /** Returns an IdeaRow. */
  children: (idea: Idea) => ReactElement;
}) {
  const [dragged, setDragged] = useState<Idea | null>(null);
  const [over, setOver] = useState<IdeaStage | null>(null);
  const columns = useMemo(() => stages.map((stage) => ({ stage, ideas: ideas.filter((idea) => idea.stage === stage) })), [ideas, stages]);
  const drop = () => {
    setDragged(null);
    setOver(null);
  };
  return (
    <div className="gutter flex min-h-0 flex-1 gap-3 overflow-x-auto overscroll-x-contain py-3 max-md:snap-x max-md:snap-mandatory">
      {columns.map(({ stage, ideas: column }) => (
        <section
          key={stage}
          aria-labelledby={`idea-stage-${stage}`}
          onDragOver={(event) => {
            if (!dragged || dragged.stage === stage) return;
            event.preventDefault();
            setOver(stage);
          }}
          onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(null); }}
          onDrop={(event) => {
            if (!dragged || dragged.stage === stage) return;
            event.preventDefault();
            onMove(dragged, stage);
            drop();
          }}
          className={cn(
            "flex min-w-60 flex-1 flex-col overflow-hidden rounded-surface border border-border-subtle bg-bg-surface max-md:w-[85%] max-md:flex-none max-md:snap-center",
            over === stage && "outline-2 outline-focus",
          )}
        >
          <h2 id={`idea-stage-${stage}`} className="flex shrink-0 items-center gap-2 border-b border-border-subtle bg-bg-elevated px-3 py-2">
            <StageLabel stage={stage} />
            <span className="text-caption text-text-secondary">{column.length}<span className="sr-only"> {column.length === 1 ? "idea" : "ideas"}</span></span>
          </h2>
          <ScrollPane className="[&_.gutter]:px-3">
            {column.length > 0 ? (
              <RowList label={stage} items={column} total={ideas.length} getKey={(idea) => idea.id}>
                {(idea) => (
                  <div
                    draggable={canMove}
                    onDragStart={(event) => {
                      event.dataTransfer.effectAllowed = "move";
                      event.dataTransfer.setDragImage(event.currentTarget, 16, 16);
                      setDragged(idea);
                    }}
                    onDragEnd={drop}
                  >
                    {children(idea)}
                  </div>
                )}
              </RowList>
            ) : <p className="p-3 text-small text-text-secondary">No ideas at this stage.</p>}
          </ScrollPane>
        </section>
      ))}
    </div>
  );
}
