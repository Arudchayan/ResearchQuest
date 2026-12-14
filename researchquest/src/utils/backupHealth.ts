import { validTaskSubtasks } from "./taskSubtasks";
import { validBackupGoals } from "./backupGoal";
import { isBackupQuest } from "./backupQuest";
import { validateFileSize } from "./security";

export type BackupData = {
  metadata: { appName: "ResearchQuest"; timestamp?: string; consistency?: unknown };
  notes: unknown[];
  papers: unknown[];
  ideas: unknown[];
  tasks: unknown[];
  topics: unknown[];
  topicNotes?: unknown[];
  topicPapers?: unknown[];
  topicIdeas?: unknown[];
  topicQuests?: unknown[];
  researchGoals?: unknown[];
  [key: string]: unknown;
};

export function isBackupData(value: unknown): value is BackupData {
  if (typeof value !== "object" || value === null) return false;
  const obj = value as Record<string, unknown>;
  if (
    typeof obj.metadata !== "object" ||
    obj.metadata === null ||
    (obj.metadata as Record<string, unknown>).appName !== "ResearchQuest"
  ) {
    return false;
  }
  for (const key of ["notes", "papers", "ideas", "tasks", "topics"]) {
    if (!Array.isArray(obj[key])) return false;
  }
  if ((obj.tasks as unknown[]).some(task => !task || typeof task !== "object" ||
    ("subtasks" in task && !validTaskSubtasks(task.subtasks)))) return false;
  if (!validBackupGoals(obj.researchGoals)) return false;
  const quests = obj["topicQuests"];
  return quests === undefined || (Array.isArray(quests) && quests.every(isBackupQuest)
    && new Set(quests.map(({ id }) => id)).size === quests.length);
}

export function summarizeBackup({
  metadata, tasks, notes, papers, researchGoals,
}: Pick<BackupData, "tasks" | "notes" | "papers" | "researchGoals"> & { metadata: { consistency?: unknown } }) {
  return {
    verified: metadata.consistency === "verified",
    counts: [tasks.length, notes.length, papers.length, researchGoals?.length ?? 0],
  };
}

export type BackupHealth = ReturnType<typeof summarizeBackup>;

export async function readBackupForPreview(file: File): Promise<BackupData> {
  const size = validateFileSize(file);
  if (!size.valid) throw new Error(size.message || "Backup file is too large.");
  let contents: string;
  try { contents = await file.text(); }
  catch { throw new Error("Could not read this backup file. Choose it again."); }
  let parsed: unknown;
  try { parsed = JSON.parse(contents); }
  catch { throw new Error("This file is not valid JSON."); }
  if (!isBackupData(parsed)) throw new Error("This is not a valid ResearchQuest backup.");
  return parsed;
}
