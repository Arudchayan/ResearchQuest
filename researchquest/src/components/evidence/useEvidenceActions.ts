import { toast } from "sonner";

import { useIdeas } from "../../hooks/useIdeas";
import type { Evidence } from "../../lib/ideaEvidence";
import { focusRecord } from "../../lib/recordFocus";
import { useAppStore } from "../../store/appStore";
import type { Idea, IdeaEvidenceStance } from "../../types/database";

/** What can be done to evidence without opening the form. */
export function useEvidenceActions() {
  const { updateIdea } = useIdeas(useAppStore((state) => state.user?.id));

  const annotation = ({ stance, rationale, locator, quote }: Evidence) => ({ stance, rationale, locator, quote });

  return {
    judge: (idea: Idea, evidence: Evidence, stance: IdeaEvidenceStance | undefined) =>
      updateIdea(idea.id, { evidence_change: { annotate: evidence.id, annotation: { ...annotation(evidence), stance } } }, idea.stage),

    /** `row` is what Undo gives the focus back to. */
    remove: async (idea: Idea, evidence: Evidence, row: string) => {
      const removed = await updateIdea(idea.id, { evidence_change: { unlink: evidence.id } }, idea.stage);
      if (!removed) return false;
      toast.success(`Removed from “${idea.title}”`, {
        action: {
          label: "Undo",
          onClick: () => {
            const { kind, id: use } = evidence;
            void updateIdea(idea.id, { evidence_change: { kind, use, annotation: annotation(evidence) } }, idea.stage)
              .then((restored) => { if (restored) focusRecord(row); });
          },
        },
      });
      return true;
    },
  };
}
