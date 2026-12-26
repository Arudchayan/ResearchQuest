/**
 * Reads of the workspace's own rows, straight from the tables under row-level
 * security. Lists select every column: a hand-kept column list is how fields
 * once went missing from the workspace without an error.
 */

import { abortable, withDeadline } from "./boundedRead";
import { libraryContinuationFilter, type LibraryContinuation } from "./libraryContinuation";
import { supabase } from "./supabase";
import type { Paper, Task } from "../types/database";

export type LibraryResource = "notes" | "papers" | "ideas" | "tasks";

export const LIBRARY_PAGE_SIZE = 100;

/** Below PostgREST's default `max-rows` of 1,000. */
const OPEN_TASK_PAGE_SIZE = 500;

/**
 * One page of a list, newest first, after `after` when given. Tasks page only
 * their completed rows here, because `readOpenTasks` reads the others whole.
 */
export function selectLibraryRows(table: LibraryResource, userId: string, after?: LibraryContinuation | null) {
  let query = supabase.from(table).select("*").eq("user_id", userId);
  if (table === "tasks") query = query.eq("completed", true);
  if (after) query = query.or(libraryContinuationFilter(after));
  return query
    .order("updated_at", { ascending: false, nullsFirst: false })
    .order("id", { ascending: true })
    .limit(LIBRARY_PAGE_SIZE);
}

/**
 * Every open task, however many. Pages follow the id, which no edit changes, so
 * a task edited during the read is neither skipped nor repeated. The count says
 * when to stop, because a server may return shorter pages than were asked for.
 */
export async function readOpenTasks(userId: string): Promise<Task[]> {
  const rows: Task[] = [];
  for (;;) {
    const last = rows[rows.length - 1];
    let query = supabase.from("tasks").select("*", { count: "exact" })
      .eq("user_id", userId).eq("completed", false);
    if (last) query = query.gt("id", last.id);
    const { data, count, error } = await withDeadline((signal) =>
      abortable(query.order("id", { ascending: true }).limit(OPEN_TASK_PAGE_SIZE), signal));
    if (error) throw error;
    const page = (data ?? []) as Task[];
    rows.push(...page);
    const more = count == null ? page.length === OPEN_TASK_PAGE_SIZE : page.length < count;
    if (!page.length || !more) return rows;
  }
}

export function selectLibraryItem<T>(table: LibraryResource, userId: string, id: string) {
  return supabase.from(table).select("*").eq("user_id", userId).eq("id", id).maybeSingle<T>();
}

/** Look beyond the loaded library window for an exact, normalized saved DOI. */
export async function findSavedPaperByDoi(
  userId: string,
  doi: string,
): Promise<Paper | null> {
  try {
    // Escape DOI punctuation before anchoring; this is exact, not a wildcard search.
    const literal = doi.replace(/[.*+?^{}()|[\]\\$]/g, "\\$&");
    const { data, error } = await supabase
      .from("papers")
      .select("*")
      .eq("user_id", userId)
      .regexIMatch("doi", "^" + literal + "$")
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    return error ? null : data;
  } catch {
    return null;
  }
}

export interface GlobalSearchRow {
  entity_type: "note" | "paper" | "idea" | "task" | "topic";
  entity_id: string;
  title: string | null;
  snippet: string | null;
  rank: number;
  updated_at: string;
  /** Which field matched; absent on servers that predate the label. */
  matched_field?: "title" | "tag" | "author" | "body";
}

/** Optional narrowing for workspace search; omitted keys keep the global default. */
export interface GlobalSearchScope {
  entityTypes?: GlobalSearchRow["entity_type"][];
  taskState?: "open" | "completed";
  topicId?: string;
  publishedFrom?: number;
  publishedTo?: number;
  sort?: "recent";
}

/** The most matches the palette can reveal; one extra row is asked for to detect more. */
export const SEARCH_RESULT_LIMIT = 100;

/** Returns the row when it can be opened safely, or nothing for a malformed hit. */
function parseSearchRow(value: unknown): GlobalSearchRow[] {
  const row = (value ?? {}) as Partial<Record<keyof GlobalSearchRow, unknown>>;
  const textOrNull = (field: unknown) => field == null || typeof field === "string";
  if (
    !["note", "paper", "idea", "task", "topic"].includes(row.entity_type as string) ||
    // The id becomes a path segment.
    typeof row.entity_id !== "string" || !/^[\w-]+$/.test(row.entity_id) ||
    !textOrNull(row.title) || !textOrNull(row.snippet)
  ) {
    return [];
  }
  return [value as GlobalSearchRow];
}

/** Null means the RPC is unavailable and the caller can show local matches. */
export async function serverSearch(
  userId: string,
  query: string,
  scope: GlobalSearchScope = {},
): Promise<GlobalSearchRow[] | null> {
  try {
    const result = await supabase.rpc("global_search", {
      search_user_id: userId,
      search_query: query,
      limit_count: SEARCH_RESULT_LIMIT + 1,
      p_entity_types: scope.entityTypes,
      p_task_state: scope.taskState,
      p_topic_id: scope.topicId,
      p_published_from: scope.publishedFrom,
      p_published_to: scope.publishedTo,
      p_sort: scope.sort,
    });
    return result?.error || !Array.isArray(result?.data)
      ? null
      : result.data.flatMap(parseSearchRow);
  } catch {
    return null;
  }
}
