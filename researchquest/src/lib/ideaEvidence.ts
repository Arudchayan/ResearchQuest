/**
 * The one record of evidence: notes and papers linked to an idea, each with an
 * optional stance, reason, place in the source and quotation. Every view reads
 * it here, and changes it by saving an `evidence_change` on the idea.
 */
import type {
  Idea, IdeaEvidenceAnnotation, IdeaEvidenceChange, IdeaEvidenceStance, Note, SourceKind,
} from "../types/database";
import { EVIDENCE_LIMITS } from "./ideaLimits";

export type EvidenceFields = Pick<Idea, "linked_note_ids" | "linked_paper_ids" | "evidence_annotations">;

/** One source of an idea and what the user recorded about it. */
export interface Evidence extends IdeaEvidenceAnnotation {
  kind: SourceKind;
  id: string;
}

export const STANCE_LABEL: Record<IdeaEvidenceStance | "unjudged", string> = {
  supports: "Supports",
  challenges: "Challenges",
  unjudged: "Not yet judged",
};

const TEXTS = ["rationale", "locator", "quote"] as const;

/** Trimmed, without what is blank or not understood: what save_idea_with_links keeps. */
function cleanAnnotation(annotation: IdeaEvidenceAnnotation | undefined): IdeaEvidenceAnnotation {
  const { stance } = annotation ?? {};
  const kept: IdeaEvidenceAnnotation = stance === "supports" || stance === "challenges" ? { stance } : {};
  for (const key of TEXTS) {
    const text: unknown = annotation?.[key];
    if (typeof text === "string" && text.trim()) kept[key] = text.trim();
  }
  return kept;
}

const LINKS = { note: "linked_note_ids", paper: "linked_paper_ids" } as const;
const KINDS = ["paper", "note"] as const;

/** Every source of an idea, papers before notes, each in the order it was linked. */
export function evidenceOf(idea: EvidenceFields): Evidence[] {
  return KINDS.flatMap((kind) =>
    (idea[LINKS[kind]] ?? []).map((id) => ({ ...cleanAnnotation(idea.evidence_annotations?.[id]), kind, id })));
}

/** What an idea records about one source; undefined when it is not linked. */
export const evidenceOn = (idea: EvidenceFields, sourceId: string): Evidence | undefined =>
  evidenceOf(idea).find(({ id }) => id === sourceId);

export type EvidenceSides = Record<IdeaEvidenceStance | "unjudged", Evidence[]>;

export function evidenceBySide(idea: EvidenceFields): EvidenceSides {
  const sides: EvidenceSides = { supports: [], challenges: [], unjudged: [] };
  for (const evidence of evidenceOf(idea)) sides[evidence.stance ?? "unjudged"].push(evidence);
  return sides;
}

/** "3 for, 1 against", or nothing before the first judgement. */
export function evidenceTally(idea: EvidenceFields): string {
  const { supports, challenges } = evidenceBySide(idea);
  return supports.length + challenges.length > 0 ? `${supports.length} for, ${challenges.length} against` : "";
}

/** What is recorded and what is missing. It counts, and never weighs or concludes. */
export function evidenceSummary(idea: EvidenceFields): string {
  const { supports, challenges, unjudged } = evidenceBySide(idea);
  const tally = evidenceTally(idea);
  if (!tally && unjudged.length === 0) return "No evidence yet.";
  return [
    tally && `${tally}.`,
    unjudged.length > 0 && `${unjudged.length} not yet judged.`,
    tally && challenges.length === 0 && "You have not recorded any counter-evidence.",
    tally && supports.length === 0 && "You have not recorded any supporting evidence.",
  ].filter(Boolean).join(" ");
}

export interface EvidenceUse {
  idea: Idea;
  evidence: Evidence;
}

/** The ideas that use a paper or note, in the order given. */
export const usesOf = (ideas: readonly Idea[], sourceId: string): EvidenceUse[] =>
  ideas.flatMap((idea) => {
    const evidence = evidenceOn(idea, sourceId);
    return evidence ? [{ idea, evidence }] : [];
  });

/** The notes linked to a paper, in the order given. */
export const notesAbout = (notes: readonly Note[], paperId: string): Note[] =>
  notes.filter((note) => note.linked_entity_ids?.includes(paperId));

const TEXT_LABEL = { rationale: "The reason", locator: "The place in the source", quote: "The quotation" } as const;

/** The limit an annotation breaks, in words, or null. */
export function annotationProblem(annotation: IdeaEvidenceAnnotation): string | null {
  for (const key of TEXTS) {
    if ((annotation[key]?.length ?? 0) > EVIDENCE_LIMITS[key]) {
      return `${TEXT_LABEL[key]} exceeds ${EVIDENCE_LIMITS[key]} characters`;
    }
  }
  return null;
}

const without = (ids: string[] | undefined, id: string) => (ids ?? []).filter((linked) => linked !== id);

/**
 * The columns one change to the evidence alters, on a stored idea or on `{}`
 * for a new one; null when it judges a source that is no longer linked.
 */
export function applyEvidenceChange(idea: EvidenceFields, change: IdeaEvidenceChange): EvidenceFields | null {
  if ("link" in change) {
    const column = LINKS[change.kind];
    return { [column]: [...new Set([...(idea[column] ?? []), ...change.link])] };
  }
  const id = "use" in change ? change.use : "unlink" in change ? change.unlink : change.annotate;
  const { [id]: annotated, ...others } = idea.evidence_annotations ?? {};
  if ("unlink" in change) {
    const column = idea.linked_note_ids?.includes(id) ? "linked_note_ids" : "linked_paper_ids";
    return { [column]: without(idea[column], id), ...(annotated ? { evidence_annotations: others } : {}) };
  }
  if ("annotate" in change && !evidenceOn(idea, id)) return null;
  const annotation = cleanAnnotation(change.annotation);
  return {
    ...("use" in change ? applyEvidenceChange(idea, { kind: change.kind, link: [id] }) : {}),
    evidence_annotations: Object.keys(annotation).length > 0 ? { ...others, [id]: annotation } : others,
  };
}

/**
 * What a change to an idea that is not on screen was written over: the
 * judgement its writer saw, or none, so that a recorded one they did not see is
 * not replaced unasked. Every other judgement is as it is stored.
 */
export function judgedOver(stored: EvidenceFields, change: IdeaEvidenceChange, seen?: EvidenceFields): NonNullable<EvidenceFields["evidence_annotations"]> {
  if (!("annotation" in change)) return stored.evidence_annotations ?? {};
  const id = "use" in change ? change.use : change.annotate;
  const over = seen?.evidence_annotations?.[id];
  const others = Object.entries(stored.evidence_annotations ?? {}).filter(([other]) => other !== id);
  return { ...Object.fromEntries(others), ...(over && { [id]: over }) };
}

/**
 * The evidence to store again when a new idea came back without a place or
 * quotation that was sent with it; null when nothing was lost. An older
 * save_idea_with_links drops both, and a plain update keeps them.
 */
export function lostEvidence(stored: EvidenceFields, sent: EvidenceFields): EvidenceFields["evidence_annotations"] {
  const linked = evidenceOf(stored);
  const wanted = (id: string) => cleanAnnotation(sent.evidence_annotations?.[id]);
  const lost = linked.filter(({ id, locator, quote }) => {
    const { locator: place, quote: passage } = wanted(id);
    return (place && !locator) || (passage && !quote);
  });
  if (lost.length === 0) return null;
  return { ...stored.evidence_annotations, ...Object.fromEntries(lost.map(({ id }) => [id, wanted(id)])) };
}
