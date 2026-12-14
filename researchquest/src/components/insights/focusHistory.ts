import { supabase } from "../../lib/supabase";
import type { FocusInsightRow } from "../../utils/insights";

type FocusPageRow = FocusInsightRow & { id: string };

export async function readFocusHistory(
  owner: string,
  start: Date,
  end: Date,
  signal: AbortSignal,
): Promise<FocusInsightRow[]> {
  const rows: FocusInsightRow[] = [];
  let cursor: string | undefined;
  // History is not in the shared stores (the shell only loads today's total).
  // Fetch only this owner's selected date window, and only on the lazy route.
  while (!signal.aborted) {
    let query = supabase.from("focus_sessions")
      .select("id,duration_seconds,target_type,target_id,completed_at")
      .eq("user_id", owner)
      .gte("completed_at", start.toISOString())
      .lt("completed_at", end.toISOString());
    if (cursor) query = query.gt("id", cursor);
    const { data, error } = await query.order("id", { ascending: true }).limit(500);
    if (error) throw error;
    const page = (data ?? []) as FocusPageRow[];
    const last = page[page.length - 1];
    if (!last) break;
    rows.push(...page);
    cursor = last.id;
  }
  return signal.aborted ? [] : rows;
}

export async function readFocusTopicBreakdown(
  owner: string,
  rows: readonly FocusInsightRow[],
  signal: AbortSignal,
): Promise<FocusInsightRow[]> {
  const [notes, papers] = await Promise.all([
    readTargetTopics(owner, rows, "note", signal),
    readTargetTopics(owner, rows, "paper", signal),
  ]);
  if (signal.aborted) return [];
  return rows.map((row) => {
    const index = row.target_type === "note" ? notes : row.target_type === "paper" ? papers : null;
    const topicIds = row.target_id && index?.get(row.target_id);
    return topicIds ? { ...row, topicIds: [...topicIds] } : row;
  });
}

async function readTargetTopics(
  owner: string,
  rows: readonly FocusInsightRow[],
  kind: "note" | "paper",
  signal: AbortSignal,
) {
  const ids = Array.from(new Set(rows.flatMap((row) =>
    row.target_type === kind && row.target_id ? [row.target_id] : [],
  )));
  const column = kind === "note" ? "note_id" : "paper_id";
  const table = kind === "note" ? "topic_notes" : "topic_papers";
  const index = new Map<string, Set<string>>();
  // Keep each filter small enough for the REST URL, even with 36-byte IDs.
  for (let i = 0; i < ids.length && !signal.aborted; i += 50) {
    let cursor: string | undefined;
    while (!signal.aborted) {
      let query = supabase.from(table).select(`id,topic_id,${column}`)
        .eq("user_id", owner).in(column, ids.slice(i, i + 50));
      if (cursor) query = query.gt("id", cursor);
      const { data, error } = await query.order("id", { ascending: true }).limit(500);
      if (error) throw error;
      const page = (data ?? []) as unknown as (Record<"id" | "topic_id", string> & Partial<Record<typeof column, string>>)[];
      const last = page[page.length - 1];
      if (!last) break;
      for (const link of page) {
        const target = link[column];
        if (!target) continue;
        const links = index.get(target) ?? new Set<string>();
        links.add(link.topic_id);
        index.set(target, links);
      }
      cursor = last.id;
    }
  }
  return index;
}
