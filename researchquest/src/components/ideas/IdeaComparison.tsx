import { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useAppStore } from "../../store/appStore";
import type { Idea } from "../../types/database";
import { Button } from "../ui/button";
import { Badge } from "../ui/Badge";
import { IDEA_STAGES } from "./ideaStages";
import { comparisonEvidence, comparisonPair } from "./ideaComparisonData";

export function IdeaComparison({ owner, selectedIds, ideas, enabled }: {
  owner: string | undefined;
  selectedIds: ReadonlySet<string>;
  ideas: readonly Idea[];
  enabled: boolean;
}) {
  const [openedIds, setOpenedIds] = useState<readonly string[] | null>(null);
  const pair = comparisonPair(owner, selectedIds, ideas);
  const open = Boolean(enabled && pair && openedIds &&
    pair.every((idea, index) => idea.id === openedIds[index]));
  // An external archive/delete/owner change cannot reopen a stale comparison.
  useEffect(() => {
    if (!open && openedIds) setOpenedIds(null);
  }, [open, openedIds]);

  return (
    <Dialog.Root open={open} onOpenChange={next => {
      setOpenedIds(next && enabled && pair ? pair.map(idea => idea.id) : null);
    }}>
      <Dialog.Trigger asChild>
        <Button type="button" variant="outline" disabled={!enabled || !pair}
          title="Select exactly two active ideas on the board">
          Compare selected ideas
        </Button>
      </Dialog.Trigger>
      {open && pair && (
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-overlay bg-overlay backdrop-blur-xs animate-fade-in" />
          <Dialog.Content
            className="fixed left-1/2 top-1/2 z-modal max-h-[calc(100dvh-1rem)] w-11/12 max-w-5xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto overscroll-contain rounded-surface border border-border-subtle bg-bg-surface p-4 shadow-lg focus:outline-hidden sm:p-6"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <Dialog.Title className="font-serif text-subtitle font-bold text-text-primary">Compare ideas</Dialog.Title>
              <Dialog.Close asChild><Button type="button" variant="outline">Close comparison</Button></Dialog.Close>
            </div>
            <Dialog.Description className="mb-4 text-small text-text-secondary">
              Read-only comparison of the two selected hypotheses. Evidence belongs to each idea separately.
            </Dialog.Description>
            <div className="grid min-w-0 gap-4 sm:grid-cols-2">
              {pair.map(idea => <IdeaComparisonColumn key={idea.id} idea={idea} owner={owner} />)}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      )}
    </Dialog.Root>
  );
}

function IdeaComparisonColumn({ idea, owner }: { idea: Idea; owner: string | undefined }) {
  const notes = useAppStore(state => state.notes);
  const papers = useAppStore(state => state.papers);
  const evidence = comparisonEvidence(idea, owner, notes ?? [], papers ?? []);
  const stage = IDEA_STAGES.find(item => item.id === idea.stage);
  return (
    <section aria-label={idea.title || "Untitled idea"} className="min-w-0 space-y-4 break-words rounded-surface border border-border-subtle bg-bg-base p-3">
      <div>
        <h3 className="text-lg font-semibold text-text-primary">{idea.title || "Untitled idea"}</h3>
        <Badge variant={stage?.badgeVariant ?? "neutral"}>{idea.stage}</Badge>
      </div>
      <div>
        <h4 className="font-medium text-text-primary">Hypothesis</h4>
        <p className="whitespace-pre-wrap text-small text-text-secondary">{idea.description?.trim() || "No hypothesis recorded."}</p>
      </div>
      <div>
        <h4 className="font-medium text-text-primary">Evidence</h4>
        {evidence.length ? (
          <ul className="space-y-2">
            {evidence.map(row => (
              <li key={row.key} className="rounded-control border border-border-subtle p-2 text-small">
                <span className="block font-medium text-text-primary">{row.label}</span>
                <span className="text-text-secondary">{row.kind === "note" ? "Note" : "Paper"} · {row.stance}</span>
                {row.rationale && <p className="whitespace-pre-wrap text-text-secondary">{row.rationale}</p>}
              </li>
            ))}
          </ul>
        ) : <p className="text-small text-text-secondary">No linked evidence.</p>}
      </div>
      <div className="space-y-2">
        <h4 className="font-medium text-text-primary">Open questions</h4>
        <dl className="space-y-2 text-small">
          <dt className="font-medium text-text-primary">What would support it?</dt>
          <dd className="whitespace-pre-wrap text-text-secondary">{idea.success_criteria?.trim() || "Not recorded."}</dd>
          <dt className="font-medium text-text-primary">What would falsify it?</dt>
          <dd className="whitespace-pre-wrap text-text-secondary">{idea.falsification_criteria?.trim() || "Not recorded."}</dd>
        </dl>
      </div>
    </section>
  );
}
