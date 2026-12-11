import type { TopicQuest } from "../types/database";

export function isBackupQuest(value: unknown): value is TopicQuest {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  const nonempty = (field: unknown) => typeof field === "string" && field.trim().length > 0;
  return nonempty(row.id) && nonempty(row.topic_id) && typeof row.objective === "string"
    && typeof row.target_count === "number" && Number.isInteger(row.target_count) && row.target_count > 0
    && typeof row.progress_count === "number" && Number.isInteger(row.progress_count) && row.progress_count >= 0
    && (row.status === "active" || row.status === "completed" || row.status === "expired")
    && (row.due_date == null || (typeof row.due_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(row.due_date)));
}
