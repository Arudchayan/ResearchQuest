import { backupCollections as collections } from "./backupCollections";
import { supabase } from "../lib/supabase";
import { downloadBackup, type ExportData } from "./export";

type BackupRows = Omit<ExportData, "metadata" | "user" | "researchGoals">;
export interface ClearBackupReceipt {
  ownerId: string;
  fingerprint: string;
  attemptId: string;
  /** Rows in the backed-up snapshot, which are exactly the rows a clear deletes. */
  counts: Record<"notes" | "papers" | "ideas" | "tasks" | "topics" | "connections" | "quests", number>;
}

export async function downloadClearBackup(userId: string): Promise<ClearBackupReceipt> {
  const { data, error } = await supabase.rpc("research_clear_snapshot");
  if (error || !data) throw new Error("Could not read a complete backup. Try again.");
  const snapshot = data as { fingerprint?: unknown; rows?: Record<string, unknown> };
  if (typeof snapshot.fingerprint !== "string" || !/^[0-9a-f]{64}$/.test(snapshot.fingerprint)
    || !snapshot.rows || typeof snapshot.rows !== "object") {
    throw new Error("The backup response was incomplete. Try again.");
  }
  for (const name of collections) {
    const collection = snapshot.rows[name];
    const ids = new Set<string>();
    if (!Array.isArray(collection) || collection.some((row: { id?: unknown; user_id?: unknown } | null) => {
      if (!row || row.user_id !== userId || typeof row.id !== "string" || !row.id || ids.has(row.id)) return true;
      ids.add(row.id);
      return false;
    })) {
      throw new Error("The backup response was incomplete. Try again.");
    }
  }
  const rows = Object.fromEntries(collections.map((name) => [name, snapshot.rows?.[name]])) as BackupRows;
  const attemptId = crypto.randomUUID();
  const topicIds = new Set(rows.topics.map(({ id }) => id));
  const noteIds = new Set(rows.notes.map(({ id }) => id));
  const paperIds = new Set(rows.papers.map(({ id }) => id));
  const ideaIds = new Set(rows.ideas.map(({ id }) => id));
  if (rows.topicQuests?.some(({ topic_id }) => !topicIds.has(topic_id))
    || rows.topicNotes.some(({ topic_id, note_id }) => !topicIds.has(topic_id) || !noteIds.has(note_id))
    || rows.topicPapers.some(({ topic_id, paper_id }) => !topicIds.has(topic_id) || !paperIds.has(paper_id))
    || rows.topicIdeas.some(({ topic_id, idea_id }) => !topicIds.has(topic_id) || !ideaIds.has(idea_id))) {
    throw new Error("Some related records changed while the backup loaded. Try again.");
  }
  await downloadBackup({ ...rows, user: null }, { requireRestorable: true });
  const counts = {
    notes: rows.notes.length, papers: rows.papers.length, ideas: rows.ideas.length,
    tasks: rows.tasks.length, topics: rows.topics.length,
    connections: rows.topicNotes.length + rows.topicPapers.length + rows.topicIdeas.length,
    quests: rows.topicQuests?.length ?? 0,
  };
  return { ownerId: userId, fingerprint: snapshot.fingerprint, attemptId, counts };
}

export type ClearResult = "cleared" | "replayed" | "stale" | "busy" | "ownership_conflict";

export async function clearBackedUpResearchData(receipt: ClearBackupReceipt): Promise<ClearResult> {
  const { data, error } = await supabase.rpc("research_clear_if_current", {
    p_attempt_id: receipt.attemptId,
    p_fingerprint: receipt.fingerprint,
  });
  if (error || !["cleared", "replayed", "stale", "busy", "ownership_conflict"].includes(data)) {
    throw new Error("Could not confirm whether data was cleared. Retry this same confirmation.");
  }
  return data as ClearResult;
}
