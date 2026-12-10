import type { Idea, Note, Paper, Task, TopicWithCounts } from "../../types/database";

const today = "2026-12-10T12:00:00.000Z";
const row = (id: string) => ({ id, user_id: "synthetic-owner", created_at: today, updated_at: today });

export const task = (id: string): Task => ({ ...row(id), title: id, priority: "medium", completed: false });
export const note = (id: string): Note => ({ ...row(id), title: id, markdown_body: "", tags: [] });
export const paper = (id: string): Paper => ({ ...row(id), title: id, authors: [], status: "To Read" });
export const idea = (id: string): Idea => ({ ...row(id), title: id, stage: "Seed" });
export const topic = (id: string, updated_at = today): TopicWithCounts => ({
  ...row(id), name: id, updated_at, note_count: 0, paper_count: 0, idea_count: 0,
});
