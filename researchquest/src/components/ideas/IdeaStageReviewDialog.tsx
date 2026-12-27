import { useState } from "react";

import { evidenceSummary } from "../../lib/ideaEvidence";
import { EVIDENCE_LIMITS } from "../../lib/ideaLimits";
import type { Idea, IdeaStage } from "../../types/database";
import { Field } from "../ui/Field";
import { FormDialog } from "../ui/FormDialog";
import { Textarea } from "../ui/input";

export interface PendingStageMove {
  idea: Idea;
  nextStage: IdeaStage;
}

interface IdeaStageReviewDialogProps {
  move: PendingStageMove | null;
  onCancel: () => void;
  /** Receives the reason the user gave, which may be empty. */
  onConfirm: (reason: string) => void;
  onCloseAutoFocus?: ((event: Event) => void) | undefined;
}

/**
 * Shown before an idea moves into a stage that says it is backed by evidence.
 * It counts what is recorded and asks why. It never prevents the move.
 */
export function IdeaStageReviewDialog({ move, ...props }: IdeaStageReviewDialogProps) {
  return move && <Review key={`${move.idea.id}:${move.nextStage}`} move={move} {...props} />;
}

function Review({ move: { idea, nextStage }, onCancel, onConfirm, onCloseAutoFocus }: IdeaStageReviewDialogProps & { move: PendingStageMove }) {
  const [reason, setReason] = useState("");
  return (
    <FormDialog
      isOpen
      onClose={onCancel}
      title={`Move to ${nextStage}`}
      description={idea.title}
      onSubmit={(event) => {
        event.preventDefault();
        onConfirm(reason.trim());
      }}
      submitText={`Move to ${nextStage}`}
      cancelText={`Keep in ${idea.stage}`}
      {...(onCloseAutoFocus ? { onCloseAutoFocus } : {})}
    >
      <p>{nextStage} means that the evidence backs it. Recorded so far: {evidenceSummary(idea)}</p>
      <Field label="Why now?" hint="Optional. It is kept in the idea’s history.">
        <Textarea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={EVIDENCE_LIMITS.rationale} rows={3} />
      </Field>
    </FormDialog>
  );
}
