import type {
  Idea,
  IdeaStage,
  IdeaStageEvent,
} from "../../types/database";
import { IDEA_STAGES } from "./ideaStages";

/** Stages that the app describes as evidence-backed. */
const REVIEWED_TARGET_STAGES: readonly IdeaStage[] = ["Supported", "Mature"];

const stageIndex = (stage: IdeaStage) => IDEA_STAGES.indexOf(stage);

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

/** Stage events, oldest first, ignoring malformed stored entries. */
export function readStageHistory(idea: Pick<Idea, "stage_history">): IdeaStageEvent[] {
  if (!Array.isArray(idea.stage_history)) return [];
  const known = new Set<string>(IDEA_STAGES);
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

/** An active idea whose review date is today or earlier. */
export const isReviewDue = (idea: Pick<Idea, "archived_at" | "next_review_date">, today = localDateISO()): boolean =>
  !isIdeaArchived(idea) && Boolean(idea.next_review_date) && (idea.next_review_date as string) <= today;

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
