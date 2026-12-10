import { supabase } from "../lib/supabase";
import type { ExportData } from "./export";

export async function readOwnedRows<T extends { id: string; user_id: string }>(table: string, userId: string): Promise<T[]> {
  const rows: T[] = [];
  const ids = new Set<string>();
  let expected: number | null = null;
  // Use the actual page length (the server may cap ranges below 500).
  while (expected === null || rows.length < expected) {
    const { data, count, error } = await supabase.from(table)
      .select("*", { count: "exact" }).eq("user_id", userId)
      .order("id", { ascending: true }).range(rows.length, rows.length + 499);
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

type BackupRows = Omit<ExportData, "metadata" | "user">;
const tables = {
  notes: "notes", papers: "papers", ideas: "ideas", tasks: "tasks", topics: "topics",
  topicNotes: "topic_notes", topicPapers: "topic_papers", topicIdeas: "topic_ideas", topicQuests: "topic_quests",
} as const satisfies Record<keyof BackupRows, string>;

export async function readCompleteBackupRows(userId: string): Promise<BackupRows> {
  const entries = await Promise.all(Object.entries(tables).map(async ([key, table]) =>
    [key, await readOwnedRows(table, userId)] as const,
  ));
  const rows = Object.fromEntries(entries) as BackupRows;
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
  return rows;
}
