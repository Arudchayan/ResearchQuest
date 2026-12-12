import { supabase } from "../lib/supabase";
import { isBackupQuest } from "./backupQuest";
import type { ExportData } from "./export";
import { toast } from "sonner";
import { logger } from "./logger";
import { validateFileSize } from "./security";

export type ImportDataResult =
  | { success: true; imported: number; skipped: number }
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

  const quests = record["topicQuests"];
  if (quests !== undefined && (!Array.isArray(quests) || !quests.every(isBackupQuest) || new Set(quests.map(({ id }) => id)).size !== quests.length)) {
    return { ok: false, error: "Invalid or duplicate review quest records in backup" };
  }
  return { ok: true, data: parsed as ExportData };
}

async function prepareImportedTasks(data: ExportData, userId: string) {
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

  return data.tasks.map(({ source_idea_id: source, ...task }) => {
    if (!source) return { ...task, user_id: userId };
    const owner = claimed.get(source);
    // Restore the task even if the user left out its idea or another task owns
    // that promotion. Do not overwrite the existing promotion relationship.
    const keepSource = includedIdeas.has(source) && (!owner || owner === task.id);
    if (keepSource) claimed.set(source, task.id);
    return { ...task, user_id: userId, source_idea_id: keepSource ? source : null };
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

  if (data.metadata.appName !== "ResearchQuest") {
    toast.error("Invalid backup file: Not a ResearchQuest backup");
    return {
      success: false,
      error: "Invalid backup file: Not a ResearchQuest backup",
    };
  }

  const toastId = toast.loading("Importing data...");
  let imported = 0;
  let skipped = 0;

  const upsertOnId = async (table: string, rows: Record<string, unknown>[]): Promise<{ imported: number; skipped: number }> => {
    if (rows.length === 0) return { imported: 0, skipped: 0 };

    // Count rows that already exist (will be skipped by ignoreDuplicates: true)
    const ids = rows.map((r) => r["id"]).filter((id): id is NonNullable<typeof id> => id != null);
    let existingCount = 0;
    if (ids.length > 0) {
      const { count, error: countError } = await supabase
        .from(table)
        .select("*", { count: "exact", head: true })
        .in("id", ids);
      if (countError) {
        logger.error(`[RQ] import count query failed: ${table}`, countError);
        throw countError;
      }
      existingCount = count ?? 0;
    }

    const { error } = await supabase.from(table).upsert(rows, {
      onConflict: "id",
      ignoreDuplicates: true,
    });
    if (error) {
      logger.error(`[RQ] import upsert failed: ${table}`, error);
      throw error;
    }
    const tableImported = rows.length - existingCount;
    imported += tableImported;
    skipped += existingCount;
    return { imported: tableImported, skipped: existingCount };
  };

  try {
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

    if (data.tasks.length > 0) {
      const tasks = await prepareImportedTasks(data, userId);
      await upsertOnId("tasks", tasks);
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

    toast.success(`Imported ${imported} rows${skipped > 0 ? ` (${skipped} skipped)` : ""}`, { id: toastId });
    return { success: true, imported, skipped };
  } catch (error) {
    logger.error("Import failed", error);
    toast.error("Failed to import data. Please check the file and try again.", {
      id: toastId,
    });
    return {
      success: false,
      error: "Failed to import data. Please check the file and try again.",
    };
  }
}
