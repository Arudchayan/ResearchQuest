import { supabase } from "./supabase";
import type { ResearchGoalSource } from "../types/database";

type LinkedGoalSource = Exclude<ResearchGoalSource, "manual">;
const COUNT_TABLE = { papers_added: "papers", notes_created: "notes" } as const;
const PAGE_SIZE = 500;

/** Count only durable rows owned by this user, since the goal was created. */
export async function readLinkedGoalProgress(
  owner: string,
  source: LinkedGoalSource,
  createdAt: string,
  asOf: Date,
  signal?: AbortSignal,
): Promise<number> {
  const start = new Date(createdAt);
  if (!owner || !Number.isFinite(start.getTime()) || !Number.isFinite(asOf.getTime())) {
    throw new Error("Goal progress is unavailable.");
  }
  signal?.throwIfAborted();
  const first = start.toISOString();
  const last = asOf.toISOString();
  if (source !== "focus_minutes") {
    const { count, error } = await supabase.from(COUNT_TABLE[source])
      .select("id", { count: "exact", head: true })
      .eq("user_id", owner).gte("created_at", first).lt("created_at", last);
    signal?.throwIfAborted();
    if (error || count === null) throw new Error("Goal progress is unavailable.");
    return count;
  }

  let cursor: string | undefined;
  let seconds = 0;
  for (;;) {
    let query = supabase.from("focus_sessions").select("id,duration_seconds")
      .eq("user_id", owner).gte("completed_at", first).lt("completed_at", last);
    if (cursor) query = query.gt("id", cursor);
    const { data, error } = await query.order("id", { ascending: true }).limit(PAGE_SIZE);
    signal?.throwIfAborted();
    if (error || !data) throw new Error("Goal progress is unavailable.");
    const end = data[data.length - 1];
    if (!end) return Math.floor(seconds / 60);
    if (end.id === cursor) throw new Error("Goal progress is unavailable.");
    seconds += data.reduce((sum, row) => sum + row.duration_seconds, 0);
    cursor = end.id;
  }
}
