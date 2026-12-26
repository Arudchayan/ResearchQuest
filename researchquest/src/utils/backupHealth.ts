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

/** Called only after app identity, version and row shapes have been checked. */
function hasBackupCollections(obj: Record<string, unknown>): obj is BackupData {
  for (const key of ["notes", "papers", "ideas", "tasks", "topics"]) {
    if (!Array.isArray(obj[key])) return false;
  }
  if ((obj.tasks as Record<string, unknown>[]).some(task =>
    "subtasks" in task && !validTaskSubtasks(task.subtasks))) return false;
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
  const parsed = JSON.parse(contents) as Record<string, unknown> | null;
  const appName = (parsed?.metadata as { appName?: unknown } | null)?.appName;
  // Report an unsupported version or the exact bad row before any lookup.
  if (parsed && (appName === "ResearchQuest" || appName === PROJECT_BACKUP_APP)) {
    assertBackupFormat(parsed);
    if (hasBackupCollections(parsed)) return parsed;
  }
  throw new Error("This is not a valid ResearchQuest backup.");
}
