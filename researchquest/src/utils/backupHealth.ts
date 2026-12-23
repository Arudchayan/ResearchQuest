import { PROJECT_BACKUP_APP, readProjectBackupFile } from "./projectBackup";
import { validTaskSubtasks } from "./taskSubtasks";
import { validBackupGoals } from "./backupGoal";
import { isBackupQuest } from "./backupQuest";
import { validateFileSize } from "./security";
import { assertBackupFormat } from "./backupFormat";

export type BackupData = {
  metadata: { appName: "ResearchQuest" | typeof PROJECT_BACKUP_APP; timestamp?: string; version?: unknown; consistency?: unknown; manifest?: Partial<Record<"notes" | "papers" | "ideas" | "tasks" | "topics" | "researchGoals", { included: boolean; count: number }>> };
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
  researchProjects?: unknown[];
  researchMilestones?: unknown[];
  [key: string]: unknown;
};

function isBackupData(value: unknown): value is BackupData {
  if (typeof value !== "object" || value === null) return false;
  const obj = value as Record<string, unknown>;
  const metadata = obj.metadata;
  if (typeof metadata !== "object" || metadata === null) return false;
  const appName = (metadata as Record<string, unknown>).appName;
  if (appName !== "ResearchQuest" && appName !== PROJECT_BACKUP_APP) return false;
  for (const key of ["notes", "papers", "ideas", "tasks", "topics"]) {
    if (!Array.isArray(obj[key])) return false;
  }
  if ((obj.tasks as unknown[]).some(task => !task || typeof task !== "object" ||
    ("subtasks" in task && !validTaskSubtasks(task.subtasks)))) return false;
  if (!validBackupGoals(obj.researchGoals)) return false;
  readProjectBackupFile(obj);
  const quests = obj["topicQuests"];
  return quests === undefined || (Array.isArray(quests) && quests.every(isBackupQuest)
    && new Set(quests.map(({ id }) => id)).size === quests.length);
}

export function summarizeBackup({
  metadata, tasks, notes, papers, researchGoals, researchProjects, researchMilestones,
}: Pick<BackupData, "tasks" | "notes" | "papers" | "researchGoals" | "researchProjects" | "researchMilestones"> & { metadata: { consistency?: unknown } }) {
  return {
    verified: metadata.consistency === "verified",
    counts: [tasks.length, notes.length, papers.length, researchGoals?.length ?? 0],
    ...(researchProjects && researchMilestones
      ? { projectCounts: { projects: researchProjects.length, milestones: researchMilestones.length } } : {}),
  };
}

export type BackupHealth = ReturnType<typeof summarizeBackup> & {
  /** Set for a file this app just wrote. */
  totals?: { records: number; connections: number; quests: number; projects: number; milestones: number };
};

export async function readBackupForPreview(file: File): Promise<BackupData> {
  const size = validateFileSize(file);
  if (!size.valid) throw new Error(size.message || "Backup file is too large.");
  let contents: string;
  try { contents = await file.text(); }
  catch { throw new Error("Could not read this backup file. Choose it again."); }
  const parsed: unknown = JSON.parse(contents);
  const appName = (parsed as { metadata?: { appName?: unknown } } | null)?.metadata?.appName;
  // Report an unsupported version or the exact bad row before any lookup.
  if (appName === "ResearchQuest" || appName === PROJECT_BACKUP_APP) assertBackupFormat(parsed as Record<string, unknown>);
  if (!isBackupData(parsed)) throw new Error("This is not a valid ResearchQuest backup.");
  return parsed;
}
