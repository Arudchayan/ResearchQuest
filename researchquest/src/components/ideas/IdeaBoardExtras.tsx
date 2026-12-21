import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Pin, X } from "lucide-react";
import type { Idea, IdeaStage } from "../../types/database";
import { cn } from "../../lib/utils";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/button";
import { pinnedIdeas } from "./ideaBoardData";
import { IDEA_STAGES } from "./ideaStages";
import type { IdeaBoardActions } from "./useIdeaBoardActions";

/** Compact pinned shortlist above the board; order and membership persist. */
export function IdeaPinnedShortlist({
  ideas,
  setSelectedIdea,
  setPinOrder,
}: {
  ideas: Idea[];
  setSelectedIdea: (idea: Idea) => void;
  setPinOrder: IdeaBoardActions["setPinOrder"];
}) {
  const pinned = pinnedIdeas(ideas.filter((idea) => !idea.archived_at));
  if (pinned.length === 0) return null;

  const swap = (index: number, other: number) => {
    const a = pinned[index];
    const b = pinned[other];
    if (!a || !b) return;
    void setPinOrder(a, b.pin_order as number);
    void setPinOrder(b, a.pin_order as number);
  };

  return (
    <section aria-label="Pinned ideas" className="mb-4 shrink-0 rounded-surface border border-border-subtle bg-bg-surface p-3">
      <h2 className="mb-2 flex items-center gap-2 text-small font-semibold text-text-primary">
        <Pin aria-hidden="true" className="h-4 w-4" />
        Pinned ({pinned.length})
      </h2>
      <ol className="flex flex-wrap gap-2">
        {pinned.map((idea, index) => {
          const title = idea.title || "Untitled";
          const stage = IDEA_STAGES.find(({ id }) => id === idea.stage) ?? IDEA_STAGES[0];
          return (
            <li key={idea.id} className="flex min-w-0 items-center gap-1 rounded-control border border-border-subtle bg-bg-base pl-2">
              <Badge variant={stage.badgeVariant}>{stage.label}</Badge>
              <button
                type="button"
                onClick={() => setSelectedIdea(idea)}
                aria-label={`Open pinned idea: ${title}`}
                className="min-w-0 max-w-48 truncate rounded px-1 text-small text-text-primary underline-offset-4 hover:underline focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus"
              >
                {title}
              </button>
              <Button type="button" variant="ghost" size="icon" disabled={index === 0}
                onClick={() => swap(index, index - 1)} aria-label={`Move ${title} earlier in pinned list`}>
                <ArrowUp aria-hidden="true" />
              </Button>
              <Button type="button" variant="ghost" size="icon" disabled={index === pinned.length - 1}
                onClick={() => swap(index, index + 1)} aria-label={`Move ${title} later in pinned list`}>
                <ArrowDown aria-hidden="true" />
              </Button>
              <Button type="button" variant="ghost" size="icon"
                onClick={() => void setPinOrder(idea, null)} aria-label={`Unpin ${title}`}>
                <X aria-hidden="true" />
              </Button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** Small-screen stage buttons that scroll to and focus a stage column. */
export function IdeaStageJump({ counts }: { counts: Record<IdeaStage, number> }) {
  const [active, setActive] = useState<IdeaStage>("Seed");

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.find((entry) => entry.isIntersecting);
        const id = visible?.target.id.replace("idea-stage-", "") as IdeaStage | undefined;
        if (id) setActive(id);
      },
      { threshold: 0.6 },
    );
    IDEA_STAGES.forEach(({ id }) => {
      const el = document.getElementById(`idea-stage-${id}`);
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, []);

  const jump = (id: IdeaStage) => {
    setActive(id);
    document.getElementById(`idea-stage-${id}`)?.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      inline: "start",
      block: "nearest",
    });
    document.getElementById(`idea-stage-heading-${id}`)?.focus({ preventScroll: true });
  };

  return (
    <nav aria-label="Jump to stage" className="mb-3 flex shrink-0 flex-wrap gap-2 lg:hidden">
      {IDEA_STAGES.map((stage) => (
        <button
          key={stage.id}
          type="button"
          onClick={() => jump(stage.id)}
          aria-current={active === stage.id ? "true" : undefined}
          aria-label={`${stage.label}, ${counts[stage.id]} ideas`}
          className={cn(
            "min-h-11 rounded-control border px-3 py-1 text-small font-medium focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus",
            active === stage.id
              ? "border-primary-500 text-text-primary"
              : "border-border-subtle text-text-secondary",
          )}
        >
          {stage.label} <span className="font-mono">{counts[stage.id]}</span>
        </button>
      ))}
    </nav>
  );
}

/** Appears while ideas are selected: move them together and retry failures. */
export function IdeaBulkBar({
  selected,
  actions,
}: {
  selected: Idea[];
  actions: Pick<IdeaBoardActions, "bulkMove" | "bulkBusy" | "bulkResult" | "clearSelection">;
}) {
  const [target, setTarget] = useState<IdeaStage>("Developing");
  const { bulkMove, bulkBusy, bulkResult, clearSelection } = actions;
  if (selected.length === 0 && !bulkResult) return null;
  const retrying = bulkResult !== null && bulkResult.failed.length > 0;

  return (
    <section aria-label="Bulk move" className="mb-3 flex shrink-0 flex-wrap items-center gap-2 rounded-surface border border-border-subtle bg-bg-surface p-3 text-small">
      <span>{`${selected.length} selected`}</span>
      <label className="flex items-center gap-2">
        Move to
        <select
          value={target}
          onChange={(event) => setTarget(event.target.value as IdeaStage)}
          className="min-h-11 rounded-control border border-border-subtle bg-bg-base px-2 py-1 md:min-h-0"
        >
          {IDEA_STAGES.map(({ id, label }) => (
            <option key={id} value={id}>{label}</option>
          ))}
        </select>
      </label>
      <Button type="button" size="sm" disabled={bulkBusy || selected.length === 0}
        onClick={() => void bulkMove(selected, target)}>
        {retrying ? "Retry failed" : "Move selected"}
      </Button>
      <Button type="button" variant="outline" size="sm" onClick={clearSelection}>
        {selected.length === 0 ? "Dismiss" : "Clear selection"}
      </Button>
      {bulkResult && (
        <p role="status" className="basis-full text-text-secondary">
          {`Moved ${bulkResult.moved} to ${bulkResult.stage}.`}
          {bulkResult.failed.length > 0 &&
            ` Failed, still selected to retry: ${bulkResult.failed.join(", ")}.`}
        </p>
      )}
    </section>
  );
}
