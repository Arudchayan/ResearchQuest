import { keptEntries, type Kept } from "../../lib/keptEntry";
import { evidenceOn, type EvidenceFields, type EvidenceSides } from "../../lib/ideaEvidence";
import type { EVIDENCE_LIMITS } from "../../lib/ideaLimits";
import type { Idea, IdeaEvidenceAnnotation, IdeaEvidenceChange } from "../../types/database";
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
export interface KeptEvidence extends EvidenceRequest {
  typed: Typed;
  change: IdeaEvidenceChange | object;
  newTitle?: string | null;
  judged?: Stance | undefined;
  typedOver?: TypedOver | null;
}
export const EMPTY_EVIDENCE: KeptEvidence = { typed: {}, change: {} };

/** What was being written when the session ended, when this is the form for it. */
export function keptFor(userId: string | undefined, { source, ideaId, quote }: EvidenceRequest): Kept<KeptEvidence> | undefined {
  // A passage selected just now starts an entry of its own.
  if (quote) return undefined;
  return keptEntries(userId, "evidence", EMPTY_EVIDENCE)
    .find(({ entry }) => (!source || source.id === entry.source?.id) && (!ideaId || ideaId === entry.ideaId));
}

const SEPARATOR: Record<EvidenceText, string> = { rationale: "\n\n", locator: "; ", quote: "\n\n" };

/** What is recorded already, followed by what is new, unless it says so already. */
const added = (key: EvidenceText, recorded = "", text = "") =>
  !recorded || recorded.includes(text) ? recorded || text : `${recorded}${SEPARATOR[key]}${text}`;

/** An idea that is not loaded cannot say what it records. A kept entry can, for its own idea and source. */
export const keptJudgement = ({ ideaId, source, change }: KeptEvidence, id: string | undefined, on: SourceRef | undefined) =>
  id && id === ideaId && on?.id === source?.id && "annotation" in change ? change : undefined;

/** What the fields show: what was typed, or else what is recorded for this pair and the passage just selected. */
export function fieldsFor(
  idea: EvidenceFields | undefined, { source, place, quote }: EvidenceRequest, typed: Typed, judged: Stance | undefined, kept?: IdeaEvidenceAnnotation,
) {
  const recorded = idea && source && evidenceOn(idea, source.id);
  const known: IdeaEvidenceAnnotation | undefined = recorded ?? kept;
  const stance: Stance = judged ?? known?.stance ?? "unjudged";
  const texts: Record<EvidenceText, string> = {
    rationale: typed.rationale ?? known?.rationale ?? "",
    locator: typed.locator ?? added("locator", known?.locator, place),
    quote: typed.quote ?? added("quote", known?.quote, quote),
  };
  return { recorded, stance, texts };
}

/** Only what was typed: without the recorded text, where the typed text stands apart from it. */
function own(key: EvidenceText, recorded: string | undefined, text: string): string {
  if (!recorded || !text.startsWith(recorded)) return text;
  const rest = text.slice(recorded.length);
  if (!rest.trim()) return "";
  // "p. 42" typed over "p. 4" is all new.
  return rest.startsWith(SEPARATOR[key]) ? rest.slice(SEPARATOR[key].length) : text;
}

/**
 * Typed text on its way to another idea or source. It leaves behind what was
 * recorded for the pair it was typed for, and follows what the next pair records.
 */
export function typedOnto(typed: Typed, before: IdeaEvidenceAnnotation | undefined, there: IdeaEvidenceAnnotation | undefined): Typed {
  return Object.fromEntries((Object.entries(typed) as [EvidenceText, string][]).flatMap(([key, text]) => {
    const mine = own(key, before?.[key]?.trim(), text);
    const recorded = there?.[key];
    // Always added, also when it says the same: it has to come off again for a third idea.
    return mine.trim() ? [[key, recorded ? `${recorded}${SEPARATOR[key]}${mine}` : mine]] : [];
  }));
}
