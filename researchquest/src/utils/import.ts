import { PROJECT_BACKUP_APP, readProjectBackupFile, type ResearchProjectBackupPair } from "./projectBackup";
import { taskChecklistAvailable } from "../lib/taskChecklistAvailability";
import { validTaskSubtasks } from "./taskSubtasks";
import { isDemoMode, supabase } from "../lib/supabase";
import { DEMO_USER_ID } from "../lib/demoData";
import { restoreDemoProjectBackupPair } from "../lib/demoSupabase";
import { toOwnedBackupGoal, validBackupGoals } from "./backupGoal";
import { restoreBackupGoals } from "./restoreBackupGoals";
import { isBackupQuest } from "./backupQuest";
import type { ExportData } from "./export";
import { toast } from "sonner";
import { logger } from "./logger";
import { validateFileSize } from "./security";
import { assertBackupFormat } from "./backupFormat";

export type ImportDataResult =
  | { success: true; imported: number; skipped: number; notRestored?: number }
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

export async function importData(
  file: File,
  userId: string,
): Promise<ImportDataResult> {
  const sizeValidation = validateFileSize(file);
  if (!sizeValidation.valid) {
    toast.error(sizeValidation.message);
    return { success: false, error: sizeValidation.message! };
  }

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

  const validated = validateImportPayload(parsed);
  if (validated.ok === false) {
    toast.error(validated.error);
    return { success: false, error: validated.error };
  }

  const data = validated.data;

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
  let projectFailure: string | undefined;
  let couldNotVerifyCount = false;
  let workspaceFailure: string | undefined;

  const upsertOnId = async (table: string, rows: Record<string, unknown>[]): Promise<{ imported: number; skipped: number }> => {
    if (rows.length === 0) return { imported: 0, skipped: 0 };

    // Preview counts can go stale. PostgREST reports the rows the
    // INSERT ... ON CONFLICT DO NOTHING statement actually inserted.
    const { error, count } = await supabase.from(table).upsert(rows, {
      onConflict: "id",
      ignoreDuplicates: true,
      count: "exact",
    });
    if (error) {
      logger.error(`[RQ] import upsert failed: ${table}`, error);
      throw error;
    }
    if (count === null || !Number.isInteger(count) || count < 0 || count > rows.length) {
      couldNotVerifyCount = true;
      throw new Error("The server did not return the number of restored records.");
    }
    const tableImported = count;
    const existingCount = rows.length - count;
    imported += tableImported;
    skipped += existingCount;
    return { imported: tableImported, skipped: existingCount };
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
        // Bind the write to the account that opened the preview, even if the
        // active session changes while the request is being sent.
        const { data: receipt, error } = await supabase.rpc("restore_project_backup_pair", {
          p_source_owner: projectPair.sourceOwner,
          p_projects: projectPair.researchProjects,
          p_milestones: projectPair.researchMilestones,
        }).setHeader("Authorization", `Bearer ${auth.session.access_token}`);
        if (error || !receipt || typeof receipt !== "object") {
          throw new Error(projectFailure = "Could not restore Projects and Milestones. No other collections were imported.");
        }
        const values: unknown[] = [
          receipt.projectsImported, receipt.milestonesImported, receipt.projectsSkipped, receipt.milestonesSkipped,
        ];
        const pairImported = Number(values[0]) + Number(values[1]);
        const pairSkipped = Number(values[2]) + Number(values[3]);
        if (!values.every((value) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0)
          || Number(values[0]) + Number(values[2]) !== projectPair.researchProjects.length
          || Number(values[1]) + Number(values[3]) !== projectPair.researchMilestones.length) {
          throw new Error(projectFailure = "Could not verify the Projects and Milestones restore. No other collections were imported.");
        }
        imported += pairImported;
        skipped += pairSkipped;
      }
    }

    const plan = {
      topics: data.topics.map((t) => ({
        id: t.id, user_id: userId, name: t.name, description: t.description, created_at: t.created_at, updated_at: t.updated_at,
      })),
      notes: data.notes.map((n) => ({ ...n, user_id: userId })),
      papers: data.papers.map((p) => ({ ...p, user_id: userId })),
      ideas: data.ideas.map((i) => ({ ...i, user_id: userId })),
      tasks,
      research_goals: (data.researchGoals ?? []).map((goal) => ({ ...toOwnedBackupGoal(goal, userId), id: goal.id.toLowerCase() })),
      topic_quests: (data.topicQuests ?? []).map(({ id, topic_id, objective, target_count, progress_count, due_date, status, created_at, updated_at }) => ({
        id, topic_id, objective, target_count, progress_count, due_date, status, created_at, updated_at, user_id: userId,
      })),
      topic_notes: (Array.isArray(data.topicNotes) ? data.topicNotes : []).map((r) => ({ ...r, user_id: userId })),
      topic_papers: (Array.isArray(data.topicPapers) ? data.topicPapers : []).map((r) => ({ ...r, user_id: userId })),
      topic_ideas: (Array.isArray(data.topicIdeas) ? data.topicIdeas : []).map((r) => ({ ...r, user_id: userId })),
    };

    // One transaction for every collection: any failure leaves the account as
    // it was. Deployments without the function keep the sequential writer.
    const { data: receipt, error: rpcError } = await supabase.rpc("restore_workspace_backup", { p_data: plan });
    const rpcMissing = !!rpcError && (rpcError.code === "PGRST202" || rpcError.code === "42883");
    if (!rpcMissing) {
      if (rpcError) {
        logger.error("[RQ] workspace restore failed", rpcError);
        throw new Error(workspaceFailure = "Failed to import data. Nothing was imported; your existing records are unchanged. Try again.");
      }
      const receiptRecord = receipt as Record<string, unknown> | null;
      const counts = [receiptRecord?.imported, receiptRecord?.skipped, receiptRecord?.notRestored ?? 0];
      const expected = Object.values(plan).reduce((sum, rows) => sum + rows.length, 0);
      if (!counts.every((value) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0)
        || Number(counts[0]) + Number(counts[1]) + Number(counts[2]) !== expected) {
        couldNotVerifyCount = true;
        throw new Error("The server did not return the number of restored records.");
      }
      imported += Number(counts[0]);
      skipped += Number(counts[1]);
      notRestored += Number(counts[2]);
      if (plan.research_goals.length > 0) {
        document.dispatchEvent(new CustomEvent("research-goals-imported", { detail: userId }));
      }
    } else {
      if (data.topics.length > 0) {
        const topics = data.topics.map((t) => ({
          id: t.id,
          user_id: userId,
          name: t.name,
          description: t.description,
          created_at: t.created_at,
          updated_at: t.updated_at,
        }));
        await upsertOnId("topics", topics);
      }

      if (data.notes.length > 0) {
        const notes = data.notes.map((n) => ({ ...n, user_id: userId }));
        await upsertOnId("notes", notes);
      }

      if (data.papers.length > 0) {
        const papers = data.papers.map((p) => ({ ...p, user_id: userId }));
        await upsertOnId("papers", papers);
      }

      if (data.ideas.length > 0) {
        const ideas = data.ideas.map((i) => ({ ...i, user_id: userId }));
        await upsertOnId("ideas", ideas);
      }

      await upsertOnId("tasks", tasks);

      if (data.researchGoals?.length) {
        const goals = await restoreBackupGoals(data.researchGoals, userId);
        imported += goals.imported;
        skipped += goals.skipped;
        notRestored += goals.notRestored;
        document.dispatchEvent(new CustomEvent("research-goals-imported", { detail: userId }));
      }

      if (data.topicQuests?.length) {
        const rows = data.topicQuests.map(({ id, topic_id, objective, target_count, progress_count, due_date, status, created_at, updated_at }) => ({
          id, topic_id, objective, target_count, progress_count, due_date, status, created_at, updated_at, user_id: userId,
        }));
        await upsertOnId("topic_quests", rows);
      }

      const topicNotes = Array.isArray(data.topicNotes) ? data.topicNotes : [];
      if (topicNotes.length > 0) {
        const rows = topicNotes.map((r) => ({ ...r, user_id: userId }));
        await upsertOnId("topic_notes", rows);
      }

      const topicPapers = Array.isArray(data.topicPapers) ? data.topicPapers : [];
      if (topicPapers.length > 0) {
        const rows = topicPapers.map((r) => ({ ...r, user_id: userId }));
        await upsertOnId("topic_papers", rows);
      }

      const topicIdeas = Array.isArray(data.topicIdeas) ? data.topicIdeas : [];
      if (topicIdeas.length > 0) {
        const rows = topicIdeas.map((r) => ({ ...r, user_id: userId }));
        await upsertOnId("topic_ideas", rows);
      }
    }

    const summary = `Imported ${imported} ${imported === 1 ? "record" : "records"}${skipped > 0 ? ` (${skipped} skipped: IDs already in use)` : ""}`;
    if (notRestored) {
      toast.warning(`${summary}. ${notRestored} research ${notRestored === 1 ? "goal was" : "goals were"} not restored.`, { id: toastId });
    } else {
      toast.success(summary, { id: toastId });
    }
    return { success: true, imported, skipped, ...(notRestored ? { notRestored } : {}) };
  } catch (error) {
    logger.error("Import failed", error);
    const message = projectFailure ?? workspaceFailure ?? (couldNotVerifyCount
      ? "The server did not confirm how many records were added. Some records may have been added; retrying preserves existing records."
      : projectPair && imported > 0
      ? "Import stopped after some records were added. Existing records were preserved; you can retry."
      : "Failed to import data. Please check the file and try again.");
    toast.error(message, { id: toastId });
    return { success: false, error: message };
  }
}
