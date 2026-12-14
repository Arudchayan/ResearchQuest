import type { ResearchGoal } from "../types/database";
import { prepareResearchGoal, RESEARCH_GOAL_SOURCES } from "./researchGoals";

function timestamp(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value));
}

function isBackupGoal(value: unknown): value is ResearchGoal {
  if (!value || typeof value !== "object") return false;
  const row = value as ResearchGoal;
  return typeof row.id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(row.id)
    && (typeof row.description === "string" || row.description === null)
    && (typeof row.target_date === "string" || row.target_date === null)
    && (row.status === "active" || row.status === "completed" || row.status === "archived")
    && RESEARCH_GOAL_SOURCES.includes(row.progress_source)
    && timestamp(row.created_at) && timestamp(row.updated_at)
    && typeof row.title === "string"
    && prepareResearchGoal({
      title: row.title,
      description: row.description ?? "",
      targetDate: row.target_date ?? "",
      targetValue: row.target_value,
      progress: row.progress,
      // Validate both kinds' stored progress, even though linked UI doesn't use it.
      source: "manual",
    }).error === undefined;
}

/** Older backups omit the collection. */
export function validBackupGoals(value: unknown): value is ResearchGoal[] | undefined {
  if (value === undefined) return true;
  return Array.isArray(value) && value.every(isBackupGoal)
    && new Set(value.map((row) => row.id.toLowerCase())).size === value.length;
}

export function toOwnedBackupGoal(row: ResearchGoal, owner: string): ResearchGoal {
  const { id, title, description, target_date, target_value, progress, progress_source, status, created_at, updated_at } = row;
  return { id, user_id: owner, title, description, target_date, target_value, progress, progress_source, status, created_at, updated_at };
}
