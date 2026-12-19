import type {
  Idea,
  IdeaEvidenceAnnotation,
  IdeaStage,
  IdeaStageEvent,
} from "../../types/database";
import { IDEA_STAGES } from "./ideaStages";

export const IDEA_CRITERIA_MAX_LENGTH = 2000;
export const IDEA_RATIONALE_MAX_LENGTH = 500;

/** Stages that the app describes as evidence-backed. */
const REVIEWED_TARGET_STAGES: readonly IdeaStage[] = ["Supported", "Mature"];

const stageIndex = (stage: IdeaStage) =>
  IDEA_STAGES.findIndex(({ id }) => id === stage);

/** A forward move into an evidence-backed stage gets a readiness review. */
export function stageNeedsReadinessReview(
  from: IdeaStage,
  to: IdeaStage,
): boolean {
  return stageIndex(to) > stageIndex(from) && REVIEWED_TARGET_STAGES.includes(to);
}

export function isIdeaArchived(idea: Pick<Idea, "archived_at">): boolean {
  return Boolean(idea.archived_at);
}

export type EvidenceKind = "note" | "paper";

export interface IdeaEvidenceRef {
  kind: EvidenceKind;
  id: string;
  annotation: IdeaEvidenceAnnotation;
}

/** Linked notes then papers, each paired with its (possibly empty) annotation. */
export function listIdeaEvidence(
  idea: Pick<Idea, "linked_note_ids" | "linked_paper_ids" | "evidence_annotations">,
): IdeaEvidenceRef[] {
  const annotations = idea.evidence_annotations ?? {};
  const refs: IdeaEvidenceRef[] = [];
  for (const id of idea.linked_note_ids ?? []) {
    refs.push({ kind: "note", id, annotation: annotations[id] ?? {} });
  }
  for (const id of idea.linked_paper_ids ?? []) {
    refs.push({ kind: "paper", id, annotation: annotations[id] ?? {} });
  }
  return refs;
}

export interface IdeaEvidenceSummary {
  total: number;
  notes: number;
  papers: number;
  supporting: number;
  challenging: number;
  unclassified: number;
}

export function summarizeIdeaEvidence(
  idea: Pick<Idea, "linked_note_ids" | "linked_paper_ids" | "evidence_annotations">,
): IdeaEvidenceSummary {
  const refs = listIdeaEvidence(idea);
  const supporting = refs.filter((r) => r.annotation.stance === "supports").length;
  const challenging = refs.filter((r) => r.annotation.stance === "challenges").length;
  return {
    total: refs.length,
    notes: refs.filter((r) => r.kind === "note").length,
    papers: refs.filter((r) => r.kind === "paper").length,
    supporting,
    challenging,
    unclassified: refs.length - supporting - challenging,
  };
}

/** Stage events, oldest first, ignoring malformed stored entries. */
export function readStageHistory(idea: Pick<Idea, "stage_history">): IdeaStageEvent[] {
  if (!Array.isArray(idea.stage_history)) return [];
  const known = new Set<string>(IDEA_STAGES.map(({ id }) => id));
  return idea.stage_history.filter(
    (event): event is IdeaStageEvent =>
      Boolean(event) &&
      known.has(event.from) &&
      known.has(event.to) &&
      typeof event.at === "string",
  );
}

/** Local calendar date as YYYY-MM-DD (the format of `next_review_date`). */
export function localDateISO(now: Date = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

export interface IdeaReviewQueue {
  due: Idea[];
  upcoming: Idea[];
}

/** Active ideas with a review date: due (today or earlier) vs upcoming. */
export function buildReviewQueue(ideas: Idea[], today: string): IdeaReviewQueue {
  const scheduled = ideas
    .filter((idea) => !isIdeaArchived(idea) && Boolean(idea.next_review_date))
    .sort((a, b) =>
      (a.next_review_date as string).localeCompare(b.next_review_date as string),
    );
  return {
    due: scheduled.filter((idea) => (idea.next_review_date as string) <= today),
    upcoming: scheduled.filter((idea) => (idea.next_review_date as string) > today),
  };
}

/** Format a stored YYYY-MM-DD date for display without time zone drift. */
export function formatReviewDate(value: string): string {
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return value;
  return new Date(year, month - 1, day).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}
