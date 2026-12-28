import { PROJECT_BACKUP_APP, readProjectBackupFile, splitProjectPair, type ResearchProjectBackupPair } from "./projectBackup";
import { taskChecklistAvailable } from "../lib/taskChecklistAvailability";
import { validTaskSubtasks } from "./taskSubtasks";
import { isDemoMode, supabase } from "../lib/supabase";
import { DEMO_USER_ID } from "../lib/demoData";
import { restoreDemoProjectBackupPair } from "../lib/demoSupabase";
import { toOwnedBackupGoal, validBackupGoals } from "./backupGoal";
import { restoreBackupGoals } from "./restoreBackupGoals";
import { isBackupQuest } from "./backupQuest";
import { findEligibleTopicLinks, TOPIC_LINK_KINDS } from "./backupTopicLinks";
import type { ExportData } from "./export";
import { toast } from "sonner";
import { logger } from "./logger";
import { assertBackupFormat } from "./backupFormat";
import { toOwnBackup } from "./backupOwner";
import { RestoreFailure, restoreWorkspace, type TableCounts } from "./restoreWorkspace";

export type ImportDataResult =
  | {
    success: true; imported: number; skipped: number; notRestored?: number; connections?: number; skippedConnections?: number;
    /** Per written table; absent when the server does not report it. */
    tables?: Record<string, TableCounts>;
    /** IDs of connections left out because a related record is missing. */
    unlinked?: Record<string, string[]>;
  }
  | { success: false; error: string };

const REQUIRED_ARRAY_KEYS = [
  "notes",
  "papers",
  "ideas",
  "tasks",
  "topics",
] as const satisfies readonly (keyof ExportData)[];

function validateImportPayload(parsed: unknown):
  | { ok: true; data: ExportData }
  | { ok: false; error: string } {
  if (!parsed || typeof parsed !== "object") {
    return { ok: false, error: "Invalid backup file: expected a JSON object" };
  }

  const record = parsed as Record<string, unknown>;

  if (!record["metadata"] || typeof record["metadata"] !== "object") {
    return { ok: false, error: "Missing required field: metadata" };
  }

  const meta = record["metadata"] as Record<string, unknown>;
  if (typeof meta["appName"] !== "string") {
    return { ok: false, error: "Missing required field: metadata.appName" };
  }

  for (const key of REQUIRED_ARRAY_KEYS) {
    if (!(key in record)) {
      return { ok: false, error: `Missing required field: ${key}` };
    }
    if (!Array.isArray(record[key])) {
      return { ok: false, error: `Invalid backup file: ${key} must be an array` };
    }
  }

  if ((record.tasks as unknown[]).some(task => !task || typeof task !== "object" ||
    ("subtasks" in task && !validTaskSubtasks(task.subtasks)))) {
    return { ok: false, error: "Invalid task checklist in backup" };
  }
  const quests = record["topicQuests"];
  if (quests !== undefined && (!Array.isArray(quests) || !quests.every(isBackupQuest) || new Set(quests.map(({ id }) => id)).size !== quests.length)) {
    return { ok: false, error: "Invalid or duplicate review quest records in backup" };
  }
  if (!validBackupGoals(record.researchGoals)) return { ok: false, error: "Invalid or duplicate research goals in backup" };
  return { ok: true, data: parsed as ExportData };
}

async function prepareImportedTasks(data: ExportData, userId: string, canWriteChecklists: boolean) {
  const includedIdeas = new Set(data.ideas.map((idea) => idea.id));
  const sources = [...new Set(data.tasks.flatMap((task) => {
    const id = task.source_idea_id;
    return id && includedIdeas.has(id) ? [id] : [];
  }))];
  const claimed = new Map<string, string>();
  for (let offset = 0; offset < sources.length; offset += 100) {
    const { data: rows, error } = await supabase.from("tasks")
      .select("id, source_idea_id")
      .eq("user_id", userId)
      .in("source_idea_id", sources.slice(offset, offset + 100));
    if (error) throw error;
    for (const row of rows ?? []) claimed.set(row.source_idea_id, row.id);
  }

  return data.tasks.map(({ source_idea_id: source, subtasks, ...task }) => {
    const row = {
      ...task,
      user_id: userId,
      // Compatible with older schemas: empty lists contain nothing to restore.
      ...(canWriteChecklists && subtasks !== undefined ? { subtasks } : {}),
    };
    if (!source) return row;
    const owner = claimed.get(source);
    // Restore the task even if the user left out its idea or another task owns
    // that promotion. Do not overwrite the existing promotion relationship.
    const keepSource = includedIdeas.has(source) && (!owner || owner === task.id);
    if (keepSource) claimed.set(source, task.id);
    return { ...row, source_idea_id: keepSource ? source : null };
  });
}

/** Raw-file adapter: read and parse, then the same writer. */
export async function importData(
  file: File,
  userId: string,
): Promise<ImportDataResult> {
  let text: string;
  try {
    text = await file.text();
  } catch {
    toast.error("Invalid JSON file");
    return { success: false, error: "Invalid JSON file" };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    toast.error("Invalid JSON file");
    return { success: false, error: "Invalid JSON file" };
  }

  return importBackup(parsed, userId);
}

/**
 * Validate an already parsed backup and write it. The rows are only read, so a
 * caller can pass the preview's objects without serialising them again.
 */
export async function importBackup(
  parsed: unknown,
  userId: string,
): Promise<ImportDataResult> {
  const validated = validateImportPayload(parsed);
  if (validated.ok === false) {
    toast.error(validated.error);
    return { success: false, error: validated.error };
  }

  const data = toOwnBackup(validated.data, userId);

  if (data.metadata.appName !== "ResearchQuest" && data.metadata.appName !== PROJECT_BACKUP_APP) {
    toast.error("Invalid backup file: Not a ResearchQuest backup");
    return {
      success: false,
      error: "Invalid backup file: Not a ResearchQuest backup",
    };
  }

  // Same checks as the preview, so the writer never reads an unchecked row.
  try { assertBackupFormat(data as unknown as Record<string, unknown>); } catch (caught) {
    const error = caught instanceof Error ? caught.message : "Invalid backup file";
    toast.error(error);
    return { success: false, error };
  }

  let projectPair: ResearchProjectBackupPair | null;
  try {
    projectPair = readProjectBackupFile(data as unknown as Record<string, unknown>);
  } catch (caught) {
    const error = caught instanceof Error ? caught.message : "Invalid project backup.";
    toast.error(error);
    return { success: false, error };
  }

  // Fail closed before writing any collection, including when Ideas are
  // deselected: clearing a source link still needs the destination column.
  if (data.tasks.some((task) => task.source_idea_id)) {
    const { error } = await supabase.from("tasks")
      .select("source_idea_id", { head: true })
      .eq("user_id", userId)
      .limit(0);
    if (error) {
      logger.error("Backup task provenance preflight failed", error);
      const message = "Task links could not be verified. Nothing was imported. Try again later or exclude Tasks.";
      toast.error(message);
      return { success: false, error: message };
    }
  }

  const taskPayloadHasChecklists = data.tasks.some((task) => task.subtasks !== undefined);
  const canWriteChecklists = !taskPayloadHasChecklists || await taskChecklistAvailable(userId);
  if (!canWriteChecklists && data.tasks.some((task) => (task.subtasks?.length ?? 0) > 0)) {
    const error = "Task checklists are unavailable. Nothing was imported. Try again once checklists are available, or exclude Tasks.";
    toast.error(error);
    return { success: false, error };
  }

  const toastId = toast.loading("Importing data...");
  let imported = 0;
  let skipped = 0;
  let notRestored = 0;
  let connections = 0;
  let skippedConnections = 0;
  const tables: Record<string, TableCounts> = {};
  let unlinked: Record<string, string[]> | undefined;
  let projectFailure: string | undefined;
  let goalsFailed = false;
  let couldNotVerifyCount = false;
  const addCounts = (table: string, { added, alreadyPresent, notRestored: missed }: TableCounts) => {
    const total = tables[table] ?? { added: 0, alreadyPresent: 0 };
    const missing = (total.notRestored ?? 0) + (missed ?? 0);
    tables[table] = {
      added: total.added + added, alreadyPresent: total.alreadyPresent + alreadyPresent,
      ...(missing ? { notRestored: missing } : {}),
    };
  };

  const upsertOnId = async (table: string, rows: Record<string, unknown>[]): Promise<{ imported: number; skipped: number }> => {
    if (rows.length === 0) return { imported: 0, skipped: 0 };

    // Preview counts can go stale. PostgREST reports the rows the
    // INSERT ... ON CONFLICT DO NOTHING statement actually inserted.
    const total = { imported: 0, skipped: 0 };
    for (let start = 0; start < rows.length; start += 500) {
      const batch = rows.slice(start, start + 500);
      const { error, count } = await supabase.from(table).upsert(batch, {
        onConflict: "id",
        ignoreDuplicates: true,
        count: "exact",
      });
      if (error) {
        logger.error(`[RQ] import upsert failed: ${table}`, error);
        throw error;
      }
      if (count === null || !Number.isInteger(count) || count < 0 || count > batch.length) {
        couldNotVerifyCount = true;
        throw new Error("The server did not return the number of restored records.");
      }
      const existingCount = batch.length - count;
      imported += count;
      skipped += existingCount;
      total.imported += count;
      total.skipped += existingCount;
      addCounts(table, { added: count, alreadyPresent: existingCount });
    }
    return total;
  };

  try {
    // Resolve existing source links before any upserts so lookup errors
    // cannot leave earlier backup collections partially restored.
    const tasks = await prepareImportedTasks(data, userId, canWriteChecklists);

    // The pair is atomic; the existing workspace importer is not a single
    // transaction. Reject a missing schema or conflicting pair before any
    // legacy collection is written.
    if (projectPair && projectPair.researchProjects.length + projectPair.researchMilestones.length > 0) {
      if (userId === DEMO_USER_ID && isDemoMode) {
        try {
          const receipt = restoreDemoProjectBackupPair(projectPair);
          imported += receipt.imported;
          skipped += receipt.skipped;
        } catch {
          throw new Error(projectFailure = "Could not restore demo Projects and Milestones. No other collections were imported.");
        }
      } else {
        if (projectPair.sourceOwner === DEMO_USER_ID) {
          throw new Error(projectFailure = "Demo Projects and Milestones can only be restored to a demo workspace.");
        }
        const { data: auth, error: authError } = await supabase.auth.getSession();
        if (authError || !auth.session || auth.session.user.id !== userId) {
          throw new Error(projectFailure = "The signed-in account changed. Nothing was imported.");
        }
        for (const { researchProjects, researchMilestones } of splitProjectPair(projectPair)) {
          // Bind the write to the account that opened the preview, even if the
          // active session changes while the request is being sent.
          const { data: receipt, error } = await supabase.rpc("restore_project_backup_pair", {
            p_source_owner: projectPair.sourceOwner,
            p_projects: researchProjects,
            p_milestones: researchMilestones,
          }).setHeader("Authorization", `Bearer ${auth.session.access_token}`);
          if (error || !receipt || typeof receipt !== "object") {
            throw new Error(projectFailure = `Could not restore ${imported ? "all " : ""}Projects and Milestones. No other collections were imported.`);
          }
          const values: unknown[] = [
            receipt.projectsImported, receipt.milestonesImported, receipt.projectsSkipped, receipt.milestonesSkipped,
          ];
          if (!values.every((value) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0)
            || Number(values[0]) + Number(values[2]) !== researchProjects.length
            || Number(values[1]) + Number(values[3]) !== researchMilestones.length) {
            throw new Error(projectFailure = "Could not verify the Projects and Milestones restore. No other collections were imported.");
          }
          imported += Number(values[0]) + Number(values[1]);
          skipped += Number(values[2]) + Number(values[3]);
        }
      }
      // The pair reports one total for both kinds.
      const added = imported;
      tables.projects_and_milestones = { added, alreadyPresent: skipped };
    }

    // Connect only records that are imported now or already stored, so a
    // partial restore never saves a link to a record it left out.
    const eligible = await findEligibleTopicLinks(data, userId);
    skippedConnections = eligible.skipped;
    if (skippedConnections) {
      unlinked = Object.fromEntries(TOPIC_LINK_KINDS.flatMap(({ key, table }) => {
        const kept = new Set<unknown>(eligible[key].map((row) => row.id));
        const ids = (data[key] ?? []).filter((row) => !kept.has(row.id)).map((row) => String(row.id).slice(0, 64));
        return ids.length ? [[table, ids]] : [];
      }));
    }

    const plan = {
      topics: data.topics.map((t) => ({
        id: t.id, user_id: userId, name: t.name, description: t.description, created_at: t.created_at, updated_at: t.updated_at,
        ...(t.kind ? { kind: t.kind } : {}),
      })),
      notes: data.notes.map((n) => ({ ...n, user_id: userId })),
      papers: data.papers.map((p) => ({ ...p, user_id: userId })),
      ideas: data.ideas.map((i) => ({ ...i, user_id: userId })),
      tasks,
      topic_quests: (data.topicQuests ?? []).map(({ id, topic_id, objective, target_count, progress_count, due_date, status, created_at, updated_at }) => ({
        id, topic_id, objective, target_count, progress_count, due_date, status, created_at, updated_at, user_id: userId,
      })),
      topic_notes: eligible.topicNotes.map((r) => ({ ...r, user_id: userId })),
      topic_papers: eligible.topicPapers.map((r) => ({ ...r, user_id: userId })),
      topic_ideas: eligible.topicIdeas.map((r) => ({ ...r, user_id: userId })),
      // Last, because nothing refers to them: an older database can refuse them.
      research_goals: (data.researchGoals ?? []).map((goal) => ({ ...toOwnedBackupGoal(goal, userId), id: goal.id.toLowerCase() })),
    };

    const stored = await restoreWorkspace(plan, (part) => {
      imported += part.imported;
      skipped += part.skipped;
      notRestored += part.notRestored;
      for (const [table, counts] of Object.entries(part.tables)) addCounts(table, counts);
    });
    if (stored) {
      if (plan.research_goals.length > 0) {
        document.dispatchEvent(new CustomEvent("research-goals-imported", { detail: userId }));
      }
    } else {
      for (const table of ["topics", "notes", "papers", "ideas", "tasks"] as const) {
        await upsertOnId(table, plan[table]);
      }

      for (const table of ["topic_quests", "topic_notes", "topic_papers", "topic_ideas"] as const) {
        const written = await upsertOnId(table, plan[table]);
        if (table !== "topic_quests") connections += written.imported;
      }

      if (data.researchGoals?.length) {
        const goals = await restoreBackupGoals(data.researchGoals, userId).catch((reason: unknown) => {
          goalsFailed = true;
          throw reason;
        });
        imported += goals.imported;
        skipped += goals.skipped;
        notRestored += goals.notRestored;
        tables.research_goals = { added: goals.imported, alreadyPresent: goals.skipped, ...(goals.notRestored ? { notRestored: goals.notRestored } : {}) };
        document.dispatchEvent(new CustomEvent("research-goals-imported", { detail: userId }));
      }
    }

    const summary = `Imported ${imported} ${imported === 1 ? "record" : "records"}${skipped > 0 ? ` (${skipped} skipped: IDs already in use)` : ""}`;
    if (notRestored) {
      toast.warning(`${summary}. ${notRestored} research ${notRestored === 1 ? "goal was" : "goals were"} not restored.`, { id: toastId });
    } else {
      toast.success(summary, { id: toastId });
    }
    return {
      success: true, imported, skipped,
      ...(notRestored ? { notRestored } : {}),
      ...(connections ? { connections } : {}),
      ...(skippedConnections ? { skippedConnections } : {}),
      ...(Object.keys(tables).length ? { tables } : {}),
      ...(unlinked ? { unlinked } : {}),
    };
  } catch (error) {
    logger.error("Import failed", error);
    const outcome = error instanceof RestoreFailure ? error.outcome : couldNotVerifyCount ? "unconfirmed" : null;
    const partial = imported > 0 ? `Already imported ${imported} records. ` : "";
    // What is stored is skipped the next time, whichever part of the file failed.
    const again = imported > 0 ? " Import the same file again to add the rest." : "";
    const message = projectFailure ?? (outcome === "rolled-back"
      ? partial + (imported ? "The remaining restore was rolled back." : "Nothing was imported; the restore was rolled back.") + again
      : outcome === "unconfirmed"
      ? partial + "The server did not confirm the restore outcome. Check your records before retrying."
      : goalsFailed
      ? `${partial}The research goals could not be restored.${imported + skipped > 0 ? " The rest of the file is in your library." : ""}`
      : imported > 0
      ? partial + "Import stopped before finishing." + again
      : "Failed to import data. Please check the file and try again.");
    toast.error(message, { id: toastId });
    return { success: false, error: message };
  }
}
