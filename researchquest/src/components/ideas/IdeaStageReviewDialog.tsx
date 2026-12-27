import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import * as Dialog from "@radix-ui/react-dialog";
import type { Idea, IdeaStage } from "../../types/database";
import { Button } from "../ui/button";
import { evidenceBySide, evidenceOf } from "../../lib/ideaEvidence";
import { EVIDENCE_LIMITS } from "../../lib/ideaLimits";

export interface PendingStageMove {
  idea: Idea;
  nextStage: IdeaStage;
}

interface Props {
  move: PendingStageMove | null;
  busy?: boolean;
  onCancel: () => void;
  /** Receives the optional reason the user gave for moving forward. */
  onConfirm: (reason: string) => void;
}

const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? "" : "s"}`;

/**
 * Nonblocking readiness review shown before an idea moves into an
 * evidence-backed stage. It never prevents the move; it lists what supports
 * the idea (or what is missing) and records an optional reason.
 */
export function IdeaStageReviewDialog({ move, busy = false, onCancel, onConfirm }: Props) {
  const [reason, setReason] = useState("");
  const moveKey = move ? `${move.idea.id}:${move.nextStage}` : null;

  useEffect(() => {
    setReason("");
  }, [moveKey]);

  if (!move) return null;
  const { idea, nextStage } = move;
  const sources = evidenceOf(idea);
  const { supports, challenges, unjudged } = evidenceBySide(idea);
  const noteCount = sources.filter(({ kind }) => kind === "note").length;
  const missing = sources.length === 0;
  const noSupport = !missing && supports.length === 0;

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !busy) onCancel();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-overlay bg-overlay backdrop-blur-xs animate-fade-in" />
        <Dialog.Content
          className="fixed left-1/2 top-1/2 z-modal max-h-[85vh] w-11/12 max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-surface border border-border-subtle bg-bg-surface p-6 shadow-lg focus:outline-hidden animate-slide-in"
          aria-describedby="idea-stage-review-summary"
        >
          <Dialog.Title className="mb-2 font-serif text-subtitle font-bold text-text-primary">
            {`Review before moving to ${nextStage}`}
          </Dialog.Title>
          <div id="idea-stage-review-summary" className="space-y-3">
            <p className="text-small text-text-secondary">
              {`"${idea.title || "Untitled Idea"}" is moving from ${idea.stage} to ${nextStage}. ${nextStage} ideas are meant to be evidence-backed.`}
            </p>
            {missing ? (
              <p
                role="status"
                className="flex items-start gap-2 rounded-control border border-warning/30 bg-warning-bg p-3 text-small text-text-primary"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
                <span>
                  No evidence is linked yet. Link a note or paper that supports this idea,
                  or continue anyway.
                </span>
              </p>
            ) : (
              <div
                role="status"
                className="flex items-start gap-2 rounded-control border border-border-subtle bg-bg-base p-3 text-small text-text-primary"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
                <div>
                  <p>
                    {`Evidence linked: ${plural(noteCount, "note")}, ${plural(sources.length - noteCount, "paper")}.`}
                  </p>
                  <p className="text-text-secondary">
                    {`${supports.length} supporting, ${challenges.length} challenging, ${unjudged.length} unclassified.`}
                  </p>
                  {noSupport && (
                    <p className="mt-1 text-warning">
                      None of the linked evidence is marked as supporting yet.
                    </p>
                  )}
                </div>
              </div>
            )}
            <div>
              <label
                htmlFor="idea-stage-review-reason"
                className="mb-1 block text-small font-medium text-text-primary"
              >
                Reason for moving forward (optional)
              </label>
              <textarea
                id="idea-stage-review-reason"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                maxLength={EVIDENCE_LIMITS.rationale}
                rows={3}
                className="w-full resize-none rounded-control border border-border-subtle bg-bg-base px-3 py-2 text-small text-text-primary placeholder:text-text-tertiary outline-hidden focus:ring-2 focus:ring-focus"
                placeholder="Saved with this stage change in the idea's history"
              />
            </div>
          </div>
          <div className="mt-4 flex justify-end gap-3">
            <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
              {`Keep in ${idea.stage}`}
            </Button>
            <Button type="button" onClick={() => onConfirm(reason.trim())} disabled={busy}>
              {missing || noSupport ? `Move to ${nextStage} anyway` : `Move to ${nextStage}`}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
