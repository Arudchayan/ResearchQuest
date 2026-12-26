import { toast } from "sonner";
import type { Fields } from "./rowMerge";
import { showUnsettledEdits, type RowTable, type StoredRow } from "./rowSaves";
import { supabase } from "./supabase";
import { useLibraryStore } from "../store/libraryStore";
import { useTasksStore } from "../store/tasksStore";
import { isMissingColumn, useTopicKindStore, type TopicKind } from "../store/topicKindStore";
import { useTopicsStore } from "../store/topicsStore";
import { logger } from "../utils/logger";
import { mergeNoteTags } from "../utils/noteTags";
import { PAPER_DETAILS_UNAVAILABLE, withoutLaterColumns } from "../utils/paperFields";
import { normalizeDoi, PAPER_DOI_ALREADY_IN_LIBRARY } from "../utils/paperUtils";
import { sortByUpdatedAt } from "../utils/sort";
import { sortTasksByDueDate } from "../utils/taskOrder";
import type { Idea, IdeaStageEvent, Note, Paper, Task, TopicWithCounts } from "../types/database";

/** The open record first: it can be one the list has not loaded. */
function find<T extends { id: string }>(id: string, selected: T | null, rows: readonly T[]): T | undefined {
  return rows.find((row) => row.id === id) ?? (selected?.id === id ? selected : undefined);
}

function replace<T extends { id: string }>(row: T, rows: T[], sort: (rows: T[]) => T[]): T[] {
  return rows.some(({ id }) => id === row.id) ? sort(rows.map((other) => (other.id === row.id ? row : other))) : rows;
}

const library = useLibraryStore.getState;

export const NOTES: RowTable<Note> = {
  name: "notes",
  label: "note",
  read: (id) => find(id, library().selectedNote, library().notes),
  show: (note) => useLibraryStore.setState(({ notes, selectedNote }) => ({
    notes: replace(note, notes, sortByUpdatedAt),
    ...(selectedNote?.id === note.id ? { selectedNote: note } : {}),
  })),
  // Hashtags follow the text they are written to; tags set elsewhere stay.
  derive: (fields, note) => typeof fields.markdown_body !== "string" || "tags" in fields ? fields
    : { ...fields, tags: mergeNoteTags(note.tags, note.markdown_body, fields.markdown_body) },
};

/** Another paper of this account already has the DOI. A failed check never blocks an edit. */
async function doiTaken(id: string, fields: Fields, userId: string) {
  if (typeof fields.doi !== "string") return null;
  try {
    const { data, error } = await supabase.from("papers").select("id")
      .eq("user_id", userId).eq("doi", normalizeDoi(fields.doi)).neq("id", id);
    if (error) logger.error("DOI duplicate check failed", error);
    return (data ?? []).length > 0 ? { message: PAPER_DOI_ALREADY_IN_LIBRARY } : null;
  } catch (error) {
    logger.error("DOI duplicate check failed", error);
    return null;
  }
}

export const PAPERS: RowTable<Paper> = {
  name: "papers",
  label: "paper",
  returns: "*",
  read: (id) => find(id, library().selectedPaper, library().papers),
  show: (paper) => useLibraryStore.setState(({ papers, selectedPaper }) => ({
    papers: replace(paper, papers, sortByUpdatedAt),
    ...(selectedPaper?.id === paper.id ? { selectedPaper: paper } : {}),
  })),
  refuse: doiTaken,
  write: async (_id, fields, send) => {
    const reply = await send(fields);
    const rest = isMissingColumn(reply.error) ? withoutLaterColumns(fields) : null;
    if (!rest) return reply;
    if (Object.keys(rest.row).length === 0) {
      toast.error(PAPER_DETAILS_UNAVAILABLE);
      return reply;
    }
    const retried = await send(rest.row);
    if (!retried.error && rest.lost) toast.warning(`Saved without some details. ${PAPER_DETAILS_UNAVAILABLE}`);
    return retried;
  },
};

export const EVIDENCE_NOT_LINKED = "This evidence is no longer linked to the idea.";

const linkedTo = (...copies: Partial<Idea>[]) => {
  const of = (key: "linked_note_ids" | "linked_paper_ids") => copies.find((copy) => copy[key])?.[key] ?? [];
  return new Set([...of("linked_note_ids"), ...of("linked_paper_ids")]);
};

const RATIONALE_MAX_LENGTH = 500;
const STAGE_HISTORY_LIMIT = 100;
const PLACE_KEEPING = ["priority_impact", "priority_effort", "priority_confidence", "pin_order"];

function stageEvent(idea: Idea, stage: Idea["stage"], reason: unknown): IdeaStageEvent {
  const text = typeof reason === "string" ? reason.trim().slice(0, RATIONALE_MAX_LENGTH) : "";
  return { from: idea.stage, to: stage, at: new Date().toISOString(), ...(text ? { reason: text } : {}) };
}

export const IDEAS: RowTable<Idea> = {
  name: "ideas",
  label: "idea",
  returns: "*",
  read: (id) => find(id, library().selectedIdea, library().ideas),
  show: (idea) => useLibraryStore.setState(({ ideas, selectedIdea }) => ({
    ideas: replace(idea, ideas, sortByUpdatedAt),
    ...(selectedIdea?.id === idea.id ? { selectedIdea: idea } : {}),
  })),
  // Each stage move is a line in the history, with its own reason.
  recordsEach: (fields) => "stage" in fields,
  // Rating or pinning an idea is not writing in it.
  keepsPlace: (fields) => Object.keys(fields).every((key) => PLACE_KEEPING.includes(key)),
  // Both are written whole, so an unread one would be replaced, not extended.
  covers: (fields, idea) =>
    (!("stage" in fields) || idea.stage_history !== undefined) &&
    (!("evidence_annotations" in fields || "linked_note_ids" in fields || "linked_paper_ids" in fields)
      || idea.evidence_annotations !== undefined),
  // Another device can unlink what this one was writing about.
  refuse: async (_id, fields, _userId, idea) => {
    const linked = linkedTo(fields, idea);
    const written = Object.keys((fields as Partial<Idea>).evidence_annotations ?? {});
    return written.some((id) => !linked.has(id) && !(id in (idea.evidence_annotations ?? {})))
      ? { message: EVIDENCE_NOT_LINKED } : null;
  },
  derive: ({ stage_change_reason: reason, ...fields }, idea) => {
    const next = { ...fields } as Partial<Idea>;
    if (next.stage && next.stage !== idea.stage && Array.isArray(idea.stage_history)) {
      next.stage_history = [...idea.stage_history, stageEvent(idea, next.stage, reason)].slice(-STAGE_HISTORY_LIMIT);
    }
    const annotations = next.evidence_annotations ?? idea.evidence_annotations;
    if (annotations && (next.linked_note_ids || next.linked_paper_ids || next.evidence_annotations)) {
      // A stance belongs to a link, so it goes when the link does.
      const linked = linkedTo(next, idea);
      const kept = Object.entries(annotations).filter(([id]) => linked.has(id));
      if (next.evidence_annotations || kept.length < Object.keys(annotations).length) {
        next.evidence_annotations = Object.fromEntries(kept);
      }
    }
    return next;
  },
};

export const TASKS: RowTable<Task> = {
  name: "tasks",
  label: "task",
  read: (id) => find(id, useTasksStore.getState().selectedTask, useTasksStore.getState().tasks),
  show: (task) => useTasksStore.setState(({ tasks, selectedTask }) => ({
    tasks: replace(task, tasks, sortTasksByDueDate),
    ...(selectedTask?.id === task.id ? { selectedTask: task } : {}),
  })),
};

export const TOPICS: RowTable<TopicWithCounts> = {
  name: "topics",
  label: "topic",
  read: (id) => find(id, useTopicsStore.getState().selectedTopic, useTopicsStore.getState().topics),
  show: (topic) => useTopicsStore.setState(({ topics, selectedTopic }) => {
    // Linking a record changes the counts without touching the topic's own row.
    const shown = find(topic.id, selectedTopic, topics) ?? topic;
    const { note_count, paper_count, idea_count } = shown;
    const next = { ...topic, note_count, paper_count, idea_count };
    return {
      topics: replace(next, topics, sortByUpdatedAt),
      ...(selectedTopic?.id === topic.id ? { selectedTopic: next } : {}),
    };
  }),
  write: async (id, fields, send) => {
    const reply = await send(fields);
    if (!("kind" in fields) || !isMissingColumn(reply.error)) return reply;
    // Until the column exists a topic's kind stays on this device.
    const { kind, ...rest } = fields;
    useTopicKindStore.getState().setKind(id, kind as TopicKind);
    return Object.keys(rest).length > 0 ? send(rest) : { data: [{}], error: null };
  },
};

export const ROW_TABLES: readonly RowTable<StoredRow>[] = [NOTES, PAPERS, IDEAS, TASKS, TOPICS] as never;

// An edit kept from an earlier visit belongs on top of its record as soon as it loads.
for (const store of [useLibraryStore, useTasksStore, useTopicsStore]) store.subscribe(showUnsettledEdits);
