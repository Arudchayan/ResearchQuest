import { IDEA_STAGES } from "../components/ideas/ideaStages";
import type { Idea, Note, Paper, ReadingStatus, Task, Topic } from "../types/database";
import { parseDateInput, todayKey } from "./time";

export const INSIGHT_RANGES = [4, 12, 52] as const;
export type InsightRange = (typeof INSIGHT_RANGES)[number];
export type FocusInsightRow = {
  duration_seconds: number;
  target_type: string | null;
  target_id: string | null;
  completed_at: string;
  topicIds?: readonly string[];
};

type Inputs = {
  papers: readonly Pick<Paper, "created_at" | "status">[];
  notes: readonly Pick<Note, "created_at">[];
  ideas: readonly Pick<Idea, "created_at" | "stage">[];
  tasks: readonly Pick<Task, "completed" | "updated_at">[];
  topics: readonly Pick<Topic, "id" | "name">[];
  focus: readonly FocusInsightRow[];
};

const STATUS: readonly ReadingStatus[] = ["To Read", "Reading", "Read"];
const DAY_MS = 86_400_000;

// Convert the local calendar date to an ordinal, rather than dividing elapsed
// local milliseconds by 24h (DST days can have 23 or 25 hours).
function localOrdinal(date: Date): number {
  const utc = new Date(0);
  utc.setUTCFullYear(date.getFullYear(), date.getMonth(), date.getDate());
  return utc.getTime() / DAY_MS;
}

export function insightStart(now: Date, weeks: InsightRange): Date {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (weeks * 7 - 1));
  return start;
}

function addFocusByTopic(
  topicSeconds: Map<string, number>,
  topics: ReadonlyMap<string, string>,
  row: FocusInsightRow,
) {
  const { target_type, target_id, duration_seconds, topicIds } = row;
  const related = target_type === "topic" && target_id ? [target_id] : (topicIds ?? []);
  for (const id of related) {
    if (topics.has(id)) topicSeconds.set(id, (topicSeconds.get(id) ?? 0) + duration_seconds);
  }
}

export function aggregateInsights(input: Inputs, weeks: InsightRange, now: Date) {
  const start = insightStart(now, weeks);
  const startOrdinal = localOrdinal(start);
  const end = todayKey(now);
  const endOrdinal = localOrdinal(now);
  const week = Array.from({ length: weeks }, (_, index) => {
    const day = new Date(start);
    day.setDate(day.getDate() + index * 7);
    return { label: todayKey(day), notes: 0, ideas: 0, focusSeconds: 0, tasks: 0 };
  });
  const month = Array.from({ length: 12 }, (_, index) => {
    const day = new Date(now);
    day.setDate(1);
    day.setMonth(day.getMonth() + index - 11);
    return { label: todayKey(day).slice(0, 7), value: 0 };
  });
  const status = STATUS.map((label) => ({ label, value: 0 }));
  const stages = IDEA_STAGES.map(({ id }) => ({ label: id, value: 0 }));
  const topicSeconds = new Map<string, number>();
  const topics = new Map(input.topics.map(({ id, name }) => [id, name]));

  function weekly(value: string) {
    const date = parseDateInput(value);
    if (!date) return undefined;
    const ordinal = localOrdinal(date);
    return ordinal > endOrdinal ? undefined : week[Math.floor((ordinal - startOrdinal) / 7)];
  }

  for (const paper of input.papers) {
    const bucket = status.find((entry) => entry.label === paper.status);
    if (bucket) bucket.value += 1;
    const date = parseDateInput(paper.created_at);
    if (!date || todayKey(date) > end) continue;
    const index = 11 - (now.getFullYear() - date.getFullYear()) * 12 - now.getMonth() + date.getMonth();
    const added = month[index];
    if (added) added.value += 1;
  }
  for (const note of input.notes) {
    const bucket = weekly(note.created_at);
    if (bucket) bucket.notes += 1;
  }
  for (const idea of input.ideas) {
    const entry = stages.find(({ label }) => label === idea.stage);
    if (entry) entry.value += 1;
    const bucket = weekly(idea.created_at);
    if (bucket) bucket.ideas += 1;
  }
  for (const task of input.tasks) {
    if (!task.completed) continue;
    const bucket = weekly(task.updated_at);
    if (bucket) bucket.tasks += 1;
  }
  for (const row of input.focus) {
    const bucket = weekly(row.completed_at);
    if (!bucket || !Number.isFinite(row.duration_seconds) || row.duration_seconds <= 0) continue;
    bucket.focusSeconds += row.duration_seconds;
    addFocusByTopic(topicSeconds, topics, row);
  }
  const focusTopics = [...topicSeconds]
    .sort(([idA, a], [idB, b]) => b - a || idA.localeCompare(idB))
    .slice(0, 5)
    .map(([id, seconds]) => ({ id, label: topics.get(id)!, seconds }));

  return { week, month, status, stages, focusTopics };
}
