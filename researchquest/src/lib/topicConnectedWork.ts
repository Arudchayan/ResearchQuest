import { supabase } from "./supabase";
import { logger } from "../utils/logger";
import { isMissingColumn } from "../store/topicKindStore";
import { deriveTitleFromMarkdown } from "../utils/text";
import type {
  Idea,
  Note,
  Paper,
  TopicEntityType,
  TopicPaperRole,
} from "../types/database";

export type ConnectedKind = "notes" | "papers" | "ideas";
export type ConnectedItem = Note | Paper | Idea;

/** Rows shown before the user asks for more. */
export const PREVIEW_SIZE = 3;
/** Rows added by one "Load more" request. */
export const PAGE_SIZE = 50;
/** Rows per request while loading a whole category (search, brief, matrix). */
export const BULK_PAGE_SIZE = 100;

interface KindConfig {
  junction: string;
  column: string;
  table: string;
  entityType: TopicEntityType;
}

export const CONNECTED_KINDS: readonly ConnectedKind[] = ["notes", "papers", "ideas"];

export const KIND_CONFIG: Record<ConnectedKind, KindConfig> = {
  notes: { junction: "topic_notes", column: "note_id", table: "notes", entityType: "note" },
  papers: { junction: "topic_papers", column: "paper_id", table: "papers", entityType: "paper" },
  ideas: { junction: "topic_ideas", column: "idea_id", table: "ideas", entityType: "idea" },
};

export const PAPER_ROLE_LABELS: Record<TopicPaperRole, string> = {
  starting_point: "Starting point",
  supporting_evidence: "Supporting evidence",
  competing_evidence: "Competing evidence",
};

export const PAPER_ROLES = Object.keys(PAPER_ROLE_LABELS) as TopicPaperRole[];

export function isPaperRole(value: unknown): value is TopicPaperRole {
  return typeof value === "string" && value in PAPER_ROLE_LABELS;
}

/** Pins per category; no more than the preview shows, so every pin stays visible. */
export const PIN_LIMIT = PREVIEW_SIZE;
export const MEMO_LIMIT = 500;

/** Topic-local data stored on a junction row. */
export interface LinkMeta {
  role?: TopicPaperRole | undefined;
  memo?: string | undefined;
  pinnedAt?: string | undefined;
  /** When the item was linked to this topic. */
  linkedAt?: string | undefined;
}

export interface LinkPage {
  items: ConnectedItem[];
  /** Exact number of links this topic has in the category. */
  total: number;
  /** Topic-local data of the returned links. */
  meta: Record<string, LinkMeta>;
  /** False before the rationale and pin columns exist in the database. */
  extended: boolean;
}

function failure(label: string, error: { message: string }): Error {
  logger.error(`Failed to load ${label}`, error);
  return new Error(error.message);
}

/**
 * Loads one ordered page of a topic's links (newest link first) plus the exact
 * total. Only the page's rows are fetched, never every linked row.
 */
export async function fetchLinkPage(
  kind: ConnectedKind,
  topicId: string,
  offset: number,
  limit: number,
  pinsFirst = true,
): Promise<LinkPage> {
  const { junction, column, table } = KIND_CONFIG[kind];
  const columns = kind === "papers" ? `${column}, role, created_at` : `${column}, created_at`;
  const read = (extended: boolean, ordered: boolean) => {
    const query = supabase
      .from(junction)
      .select(
        extended ? `${columns}, pinned_at${kind === "papers" ? ", memo" : ""}` : columns,
        { count: "exact" },
      )
      .eq("topic_id", topicId);
    // Pinned links first, in the order they were pinned.
    if (extended && ordered) query.order("pinned_at", { ascending: true, nullsFirst: false });
    return query
      .order("created_at", { ascending: false, nullsFirst: false })
      .order(column, { ascending: true })
      .range(offset, offset + limit - 1);
  };
  let extended = true;
  let { data, error, count } = await read(extended, pinsFirst);
  if (isMissingColumn(error)) {
    extended = false;
    ({ data, error, count } = await read(extended, pinsFirst));
  }
  if (error) throw failure(junction, error);

  const time = (value: unknown, missing: number) =>
    typeof value === "string" ? Date.parse(value) : missing;
  const links = ((data ?? []) as unknown as Record<string, unknown>[]).flatMap((row) => {
    const id = row[column];
    return typeof id === "string"
      ? [{ id, row, pinned: time(row["pinned_at"], Infinity), linked: time(row["created_at"], -Infinity) }]
      : [];
  });
  // Pins, then "latest": the junction's created_at (newest link first, id as
  // tiebreak). The query is ordered the same way; sorting again keeps the page
  // stable if a response arrives reordered.
  links.sort((a, b) =>
    pinsFirst && a.pinned !== b.pinned
      ? a.pinned < b.pinned ? -1 : 1
      : b.linked !== a.linked
        ? b.linked > a.linked ? 1 : -1
        : a.id.localeCompare(b.id),
  );
  const total = typeof count === "number" ? count : offset + links.length;
  const meta: Record<string, LinkMeta> = {};
  for (const { id, row } of links) {
    const { role, memo, pinned_at: pinnedAt, created_at: linkedAt } = row;
    meta[id] = {
      role: isPaperRole(role) ? role : undefined,
      memo: typeof memo === "string" && memo ? memo : undefined,
      pinnedAt: typeof pinnedAt === "string" ? pinnedAt : undefined,
      linkedAt: typeof linkedAt === "string" ? linkedAt : undefined,
    };
  }
  if (links.length === 0) return { items: [], total, meta, extended };

  const { data: rows, error: rowsError } = await supabase
    .from(table)
    .select("*")
    .in("id", links.map((link) => link.id));
  if (rowsError) throw failure(table, rowsError);

  const byId = new Map(
    ((rows ?? []) as ConnectedItem[]).map((row) => [row.id, row] as const),
  );
  const items = links.flatMap((link) => {
    const row = byId.get(link.id);
    return row ? [row] : [];
  });
  return { items, total, meta, extended };
}

export function connectedItemTitle(kind: ConnectedKind, item: ConnectedItem): string {
  if ("title" in item && item.title) return item.title;
  return kind === "notes" ? deriveTitleFromMarkdown((item as Note).markdown_body) : "Untitled";
}

function searchableText(kind: ConnectedKind, item: ConnectedItem): string {
  const parts: unknown[] = [connectedItemTitle(kind, item)];
  if (kind === "papers") {
    const paper = item as Paper;
    parts.push(paper.authors, paper.doi, paper.abstract, paper.status, paper.publication_date);
  } else if (kind === "notes") {
    const note = item as Note;
    parts.push(note.markdown_body, note.tags);
  } else {
    const idea = item as Idea;
    parts.push(idea.description, idea.stage);
  }
  return parts
    .flat()
    .filter((part): part is string => typeof part === "string")
    .join("\n")
    .toLowerCase();
}

/** Every whitespace-separated term must appear in the item's title or metadata. */
export function matchesConnectedQuery(
  kind: ConnectedKind,
  item: ConnectedItem,
  query: string,
): boolean {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const text = searchableText(kind, item);
  return terms.every((term) => text.includes(term));
}

export interface PaperReference {
  noteId: string;
  title: string;
}

const REFERENCE_CHUNK = 50;

/**
 * For the given papers, finds the notes linked to this topic that store the
 * paper's id in `linked_entity_ids`. Notes outside the topic are ignored.
 */
export async function fetchTopicPaperReferences(
  topicId: string,
  paperIds: readonly string[],
): Promise<Record<string, PaperReference[]>> {
  const references: Record<string, PaperReference[]> = {};
  for (let start = 0; start < paperIds.length; start += REFERENCE_CHUNK) {
    const chunk = paperIds.slice(start, start + REFERENCE_CHUNK);
    const { data, error } = await supabase
      .from("notes")
      .select("id, title, markdown_body, linked_entity_ids")
      .overlaps("linked_entity_ids", chunk)
      .limit(BULK_PAGE_SIZE);
    if (error) throw failure("notes", error);
    const candidates = (data ?? []) as Pick<
      Note,
      "id" | "title" | "markdown_body" | "linked_entity_ids"
    >[];
    if (candidates.length === 0) continue;

    const { data: links, error: linksError } = await supabase
      .from("topic_notes")
      .select("note_id")
      .eq("topic_id", topicId)
      .in("note_id", candidates.map((note) => note.id));
    if (linksError) throw failure("topic_notes", linksError);
    const inTopic = new Set(
      ((links ?? []) as { note_id: string }[]).map((link) => link.note_id),
    );

    for (const note of candidates) {
      if (!inTopic.has(note.id)) continue;
      for (const paperId of note.linked_entity_ids ?? []) {
        if (!chunk.includes(paperId)) continue;
        const list = (references[paperId] ??= []);
        if (list.some((entry) => entry.noteId === note.id)) continue;
        list.push({
          noteId: note.id,
          title: note.title || deriveTitleFromMarkdown(note.markdown_body),
        });
      }
    }
  }
  return references;
}

export interface ExistingCandidate {
  item: ConnectedItem;
  linked: boolean;
}

const CANDIDATE_LIMIT = 20;
const SEARCH_COLUMNS: Record<ConnectedKind, string[]> = {
  notes: ["title", "markdown_body"],
  papers: ["title", "doi"],
  ideas: ["title", "description"],
};

/** Finds the user's existing items of one kind whose name matches `query`. */
export async function searchExistingItems(
  kind: ConnectedKind,
  topicId: string,
  userId: string,
  query: string,
): Promise<ExistingCandidate[]> {
  const { junction, column, table } = KIND_CONFIG[kind];
  let request = supabase.from(table).select("*").eq("user_id", userId);
  const term = query.replace(/[%\\",]/g, " ").trim();
  if (term) {
    request = request.or(
      SEARCH_COLUMNS[kind].map((name) => `${name}.ilike."%${term}%"`).join(","),
    );
  }
  const { data, error } = await request
    .order("updated_at", { ascending: false })
    .limit(CANDIDATE_LIMIT);
  if (error) throw failure(table, error);
  const items = (data ?? []) as ConnectedItem[];
  if (items.length === 0) return [];

  const { data: links, error: linksError } = await supabase
    .from(junction)
    .select(column)
    .eq("topic_id", topicId)
    .in(column, items.map((item) => item.id));
  if (linksError) throw failure(junction, linksError);
  const linked = new Set(
    ((links ?? []) as unknown as Record<string, unknown>[]).map((row) => row[column]),
  );
  return items.map((item) => ({ item, linked: linked.has(item.id) }));
}

/**
 * The topic's starting paper when it is beyond the loaded page. Fails quietly:
 * before the role column exists there is none.
 */
export async function fetchStartingPaperId(topicId: string): Promise<string | undefined> {
  const { data } = await supabase
    .from("topic_papers")
    .select("paper_id")
    .eq("topic_id", topicId)
    .eq("role", "starting_point")
    .order("created_at", { ascending: false })
    .limit(1);
  return (data as { paper_id: string }[] | null)?.[0]?.paper_id;
}

/** A topic has one starting point: marking a paper takes the role from any other. */
export async function clearOtherStartingPoints(topicId: string, paperId: string, userId: string): Promise<string[]> {
  const { data, error } = await supabase
    .from("topic_papers")
    .update({ role: null })
    .eq("topic_id", topicId)
    .eq("user_id", userId)
    .eq("role", "starting_point")
    .neq("paper_id", paperId)
    .select("paper_id");
  if (error) throw failure("topic_papers", error);
  return ((data ?? []) as { paper_id: string }[]).map((row) => row.paper_id);
}

/** Persists a link's topic-local role, rationale or pin (null clears a value). */
export async function updateTopicLink(
  kind: ConnectedKind,
  topicId: string,
  itemId: string,
  userId: string,
  patch: { role?: TopicPaperRole | null; memo?: string | null; pinned_at?: string | null },
): Promise<void> {
  const { junction, column } = KIND_CONFIG[kind];
  const { data, error } = await supabase
    .from(junction)
    .update(patch)
    .eq("topic_id", topicId)
    .eq(column, itemId)
    .eq("user_id", userId)
    .select(column);
  if (error) {
    logger.error("Failed to update topic link", error);
    throw new Error(error.message);
  }
  if (!data?.length) throw new Error("This link was removed elsewhere. Refresh the topic.");
}
