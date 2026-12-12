import { readOwnedRows } from "./backupRows";
import { downloadBackup, type ExportData } from "./export";

type BackupRows = Omit<ExportData, "metadata" | "user" | "researchGoals">;
const tables = {
  notes: "notes", papers: "papers", ideas: "ideas", tasks: "tasks", topics: "topics",
  topicNotes: "topic_notes", topicPapers: "topic_papers", topicIdeas: "topic_ideas", topicQuests: "topic_quests",
} as const satisfies Record<keyof BackupRows, string>;

export async function downloadClearBackup(userId: string): Promise<void> {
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
  downloadBackup({ ...rows, user: null }, { requireRestorable: true });
}
