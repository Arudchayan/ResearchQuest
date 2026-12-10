import type { ResearchGoal, ResearchGoalSource } from "../types/database";

export const RESEARCH_GOAL_SOURCES = ["manual", "papers_added", "notes_created", "focus_minutes"] as const;

export interface ResearchGoalInput {
  title: string;
  description: string;
  targetDate: string;
  targetValue: number;
  progress: number;
  source: ResearchGoalSource;
}

type GoalFields = Pick<ResearchGoal, "title" | "description" | "target_date" | "target_value" | "progress" | "progress_source">;

function isoDay(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const timestamp = Date.parse(value + "T00:00:00.000Z");
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value
    ? timestamp
    : null;
}

export function prepareResearchGoal(input: ResearchGoalInput):
  | { fields: GoalFields; error?: never }
  | { fields?: never; error: string } {
  const title = input.title.trim();
  if (title.length < 1 || title.length > 120) return { error: "Enter a goal title of 1–120 characters." };
  if (!Number.isInteger(input.targetValue) || input.targetValue < 1 || input.targetValue > 10_000) {
    return { error: "Set a whole-number target between 1 and 10,000." };
  }
  if (!RESEARCH_GOAL_SOURCES.includes(input.source)) return { error: "Choose a valid progress source." };
  if (input.targetDate && (isoDay(input.targetDate) === null || input.targetDate < "2000-01-01")) {
    return { error: "Choose a valid target date on or after January 1, 2000." };
  }
  if (input.source === "manual" && (!Number.isSafeInteger(input.progress) || input.progress < 0 || input.progress > 2_147_483_647)) {
    return { error: "Enter a nonnegative whole number for progress." };
  }
  return { fields: {
    title, description: input.description.trim() || null,
    target_date: input.targetDate || null, target_value: input.targetValue,
    progress: input.source === "manual" ? input.progress : 0, progress_source: input.source,
  } };
}

export function researchGoalDaysRemaining(targetDate: string | null, today: string): number | null {
  const target = targetDate === null ? null : isoDay(targetDate);
  const current = isoDay(today);
  return target === null || current === null ? null : (target - current) / 86_400_000;
}

type SourceProgress = Partial<Record<Exclude<ResearchGoalSource, "manual">, number>>;

/** Linked counts are only supplied after the owner's full time window is loaded. */
export function displayedResearchGoalProgress(
  goal: Pick<ResearchGoal, "progress" | "progress_source">,
  counts: SourceProgress,
): number | null {
  return goal.progress_source === "manual" ? goal.progress : (counts[goal.progress_source] ?? null);
}
