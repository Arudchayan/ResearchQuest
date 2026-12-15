import { parseProjectBackupPair } from "./projectBackup";
import { backupCollections as collections, backupTables } from "./backupCollections";
import { supabase } from "../lib/supabase";
import { validBackupGoals } from "./backupGoal";
import type { ResearchGoal } from "../types/database";
import { isBackupQuest } from "./backupQuest";
import type { ExportData } from "./export";

type OwnedRow = { id: string; user_id: string };

export function readOwnedRows<T extends OwnedRow>(table: string, userId: string): Promise<T[]>;
export function readOwnedRows<T extends OwnedRow>(table: "research_goals", userId: string, allowMissing: true): Promise<T[] | null>;
export async function readOwnedRows<T extends OwnedRow>(table: string, userId: string, allowMissing = false): Promise<T[] | null> {
  const rows: T[] = [];
  const ids = new Set<string>();
  let expected: number | null = null;
  // Use the actual page length (the server may cap ranges below 500).
  while (expected === null || rows.length < expected) {
    const { data, count, error } = await supabase.from(table)
      .select("*", { count: "exact" }).eq("user_id", userId)
      .order("id", { ascending: true }).range(rows.length, rows.length + 499);
    // Only the first request for the new optional collection can report an
    // absent table. Permissions, transient errors and later-page failures
    // must not turn a partial read into a backup.
    if (allowMissing && expected === null && error && (
      error.code === "PGRST205" ||
      (error.code === "42P01" && error.message === 'relation "public.research_goals" does not exist')
    )) return null;
    if (error || !data || count === null || (expected !== null && count !== expected)) {
      throw new Error(`Could not read a complete backup of ${table}. Try again.`);
    }
    expected = count;
    if ((!data.length && rows.length < expected) || rows.length + data.length > expected) {
      throw new Error(`The ${table} backup is incomplete. Try again.`);
    }
    for (const row of data as T[]) {
      if (row.user_id !== userId || typeof row.id !== "string" || !row.id || ids.has(row.id)) {
        throw new Error(`The ${table} backup changed while loading. Try again.`);
      }
      ids.add(row.id);
      rows.push(row);
    }
  }
  return rows;
}

export async function readBackupGoals(userId: string): Promise<ResearchGoal[] | null> {
  const stored = await readOwnedRows<ResearchGoal>("research_goals", userId, true);
  if (stored === null) return null;
  const rows = stored.map(goal => ({
    ...goal, progress_source: goal.progress_source === undefined ? "manual" as const : goal.progress_source,
  }));
  if (!validBackupGoals(rows)) throw new Error("Research goals could not be included in a restorable backup. No file was downloaded.");
  return rows;
}

type BackupRows = Omit<ExportData, "metadata" | "user">;
// Validate core non-null data, not just IDs. Empty text is data, not a
// missing field; don't reject legitimate blank notes or nullable metadata.
function hasRequiredBackupData(collection: typeof collections[number], row: Record<string, unknown>): boolean {
  switch (collection) {
    case "notes": return typeof row.markdown_body === "string";
    case "papers":
    case "ideas": return typeof row.title === "string";
    case "tasks": return typeof row.title === "string" && typeof row.completed === "boolean"
      && typeof row.priority === "string";
    case "topics": return typeof row.name === "string";
    case "topicQuests": return isBackupQuest(row);
    default: return true; // Link endpoints are checked against the included parents below.
  }
}

const missingSnapshotSchema = new Set(["PGRST202", "PGRST204", "42703"]);

export async function readCompleteBackupSnapshot(userId: string, includeProjects = false): Promise<Omit<ExportData, "metadata"> | null> {
  const { data, error } = await supabase.rpc(includeProjects ? "read_backup_snapshot_with_projects" : "read_backup_snapshot");
  if (error && (includeProjects ? error.code === "PGRST202" : missingSnapshotSchema.has(error.code))) return null;
  if (error || !data) throw new Error("Could not read a complete workspace backup. Try again.");
  const response = data as Record<string, unknown>;
  const validated = validateWorkspaceBackup(response, userId);
  if (!includeProjects) return validated;
  const { researchProjects, researchMilestones } = parseProjectBackupPair(response, userId);
  return { ...validated, researchProjects, researchMilestones };
}

// Older deployments can still export all pages, but separate reads are not
// one transaction. Even when validation passes, never confirm this as a full backup.
export async function readUnverifiedWorkspaceBackup(
  userId: string,
  user: ExportData["user"],
): Promise<Omit<ExportData, "metadata">> {
  const entries = await Promise.all(collections.map(async (name) => [
    name, await readOwnedRows(backupTables[name], userId),
  ] as const));
  return validateWorkspaceBackup({ ...Object.fromEntries(entries), user }, userId);
}

function validateWorkspaceBackup(rows: Record<string, unknown>, userId: string): Omit<ExportData, "metadata"> {
  const user = rows.user as { id?: unknown } | null | undefined;
  if (user?.id !== userId) {
    throw new Error("The workspace backup response was incomplete. Try again.");
  }
  const ids = Object.fromEntries(collections.map((name) => {
    const collection = rows[name];
    const entityIds = new Set<string>();
    if (!Array.isArray(collection) || collection.some((row: Record<string, unknown> | null) => {
      if (!row || row.user_id !== userId || typeof row.id !== "string" || !row.id || entityIds.has(row.id)
        || !hasRequiredBackupData(name, row)) return true;
      entityIds.add(row.id);
      return false;
    })) {
      throw new Error("The workspace backup response was incomplete. Try again.");
    }
    return [name, entityIds];
  }));
  const backupRows = Object.fromEntries(collections.map((name) => [name, rows[name]])) as BackupRows;
  if (backupRows.topicQuests?.some(({ topic_id }) => !ids.topics.has(topic_id))
    || backupRows.topicNotes.some(({ topic_id, note_id }) => !ids.topics.has(topic_id) || !ids.notes.has(note_id))
    || backupRows.topicPapers.some(({ topic_id, paper_id }) => !ids.topics.has(topic_id) || !ids.papers.has(paper_id))
    || backupRows.topicIdeas.some(({ topic_id, idea_id }) => !ids.topics.has(topic_id) || !ids.ideas.has(idea_id))) {
    throw new Error("Some related records are missing from the workspace backup. Try again.");
  }
  const goals = rows.researchGoals;
  if (goals !== undefined && (!validBackupGoals(goals) || goals.some(goal => goal.user_id !== userId))) {
    throw new Error("The research goals in the workspace backup were incomplete. Try again.");
  }
  return { ...backupRows, ...(goals === undefined ? {} : { researchGoals: goals }), user: user as ExportData["user"] };
}
