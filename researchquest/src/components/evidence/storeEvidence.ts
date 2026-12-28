import type { useIdeas } from "../../hooks/useIdeas";
import { evidenceOn } from "../../lib/ideaEvidence";
import { EVIDENCE_LIMITS } from "../../lib/ideaLimits";
import { isHeldBack } from "../../lib/rowSaves";
import type { Idea, IdeaEvidenceChange } from "../../types/database";
import { baseOf, type EvidenceText, type KeptEvidence } from "./keptEvidence";

type Ideas = Pick<ReturnType<typeof useIdeas>, "createIdea" | "updateIdea">;

export interface StoredEvidence {
  ideaId: string;
  /** False when a new idea came back without all of its evidence: it has to be saved again, to that idea. */
  whole: boolean;
}

/** Whether a new idea came back with all that was recorded in it. */
function isWhole(created: Idea, change: IdeaEvidenceChange): boolean {
  if (!("use" in change)) return true;
  const stored = evidenceOn(created, change.use);
  return stored !== undefined && (Object.keys(EVIDENCE_LIMITS) as EvidenceText[])
    .every((key) => (stored[key] ?? "") === (change.annotation?.[key] ?? "").trim());
}

/** Stores an entry of evidence in its idea, or in a new one. Null while it is stored nowhere. */
export async function storeEvidence({ change, newTitle, ideaId, typedOver }: KeptEvidence, { createIdea, updateIdea }: Ideas): Promise<StoredEvidence | null> {
  if (Object.keys(change).length === 0) return null;
  const evidence_change = change as IdeaEvidenceChange;
  if (typeof newTitle === "string") {
    // Meant for an idea without a name yet, and not for the one chosen before it.
    if (!newTitle.trim()) return null;
    const created = await createIdea({ title: newTitle, evidence_change });
    return created && { ideaId: created.id, whole: isHeldBack("ideas", created.id) || isWhole(created, evidence_change) };
  }
  if (!ideaId) return null;
  const stored = (await updateIdea(ideaId, { evidence_change }, undefined, baseOf(typedOver, ideaId))) || isHeldBack("ideas", ideaId);
  return stored ? { ideaId, whole: true } : null;
}
