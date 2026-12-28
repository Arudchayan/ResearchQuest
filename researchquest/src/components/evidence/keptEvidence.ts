import { keptEntry } from "../../lib/keptEntry";
import { evidenceOn, type EvidenceFields, type EvidenceSides } from "../../lib/ideaEvidence";
import type { EVIDENCE_LIMITS } from "../../lib/ideaLimits";
import type { Idea, IdeaEvidenceChange } from "../../types/database";
import type { SourceRef } from "./sources";

export interface EvidenceRequest {
  /** The paper or note to use. Without it, the form asks. */
  source?: SourceRef | undefined;
  /** The idea to use it in. Without it, the form asks, and can start a new one. */
  ideaId?: string | undefined;
  /** A passage selected in the source, and where in it that is. */
  quote?: string | undefined;
  place?: string | undefined;
}

export type Stance = keyof EvidenceSides;
export type EvidenceText = keyof typeof EVIDENCE_LIMITS;
export type Typed = Partial<Record<EvidenceText, string>>;

/** What an idea recorded when typing began: a save must notice what changed elsewhere since. */
export interface TypedOver {
  id: string;
  annotations: NonNullable<Idea["evidence_annotations"]>;
}
export const recordedNow = (idea: Pick<Idea, "id" | "evidence_annotations">): TypedOver => ({ id: idea.id, annotations: idea.evidence_annotations ?? {} });
export const baseOf = (typedOver: TypedOver | null | undefined, ideaId: string | undefined): Partial<Idea> | undefined =>
  typedOver && typedOver.id === ideaId ? { evidence_annotations: typedOver.annotations } : undefined;

/** What the form held that was stored nowhere, and the change that would store it. */
export interface KeptEvidence {
  typed: Typed;
  change: IdeaEvidenceChange | object;
  source?: SourceRef | undefined;
  ideaId?: string | undefined;
  newTitle?: string | null;
  judged?: Stance | undefined;
  typedOver?: TypedOver | null;
}
export const EMPTY_EVIDENCE: KeptEvidence = { typed: {}, change: {} };

/** What was being written when the session ended, when this is the form for it. */
export function keptFor(userId: string | undefined, { source, ideaId, quote }: EvidenceRequest): KeptEvidence | null {
  const kept = quote ? null : keptEntry(userId, "evidence", EMPTY_EVIDENCE);
  return kept && (!source || source.id === kept.source?.id) && (!ideaId || ideaId === kept.ideaId) ? kept : null;
}

const SEPARATOR: Record<EvidenceText, string> = { rationale: "\n\n", locator: "; ", quote: "\n\n" };

/** What is recorded already, followed by what is new, unless it says so already. */
const added = (key: EvidenceText, recorded = "", text = "") =>
  !recorded || recorded.includes(text) ? recorded || text : `${recorded}${SEPARATOR[key]}${text}`;

/** What the fields show: what was typed, or else what is recorded for this pair and the passage just selected. */
export function fieldsFor(idea: EvidenceFields | undefined, { source, place, quote }: EvidenceRequest, typed: Typed, judged: Stance | undefined) {
  const recorded = idea && source && evidenceOn(idea, source.id);
  const stance: Stance = judged ?? recorded?.stance ?? "unjudged";
  const texts: Record<EvidenceText, string> = {
    rationale: typed.rationale ?? recorded?.rationale ?? "",
    locator: typed.locator ?? added("locator", recorded?.locator, place),
    quote: typed.quote ?? added("quote", recorded?.quote, quote),
  };
  return { recorded, stance, texts };
}

/** Another idea can say something about this source already: what was typed joins it. */
export function typedOnto(idea: EvidenceFields | undefined, source: SourceRef | undefined, typed: Typed): Typed {
  const there = idea && source && evidenceOn(idea, source.id);
  if (!there) return typed;
  return Object.fromEntries((Object.entries(typed) as [EvidenceText, string][]).map(([key, text]) =>
    [key, text.trim() ? added(key, there[key], text) : there[key] ?? text]));
}
