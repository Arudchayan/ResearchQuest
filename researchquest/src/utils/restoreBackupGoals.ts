import { supabase } from "../lib/supabase";
import type { ResearchGoal } from "../types/database";
import { toOwnedBackupGoal } from "./backupGoal";

const BATCH = 100;

/** Counts effects of this restore, not rows expected to insert during preview. */
export async function restoreBackupGoals(goals: readonly ResearchGoal[], owner: string) {
  const totals = { imported: 0, skipped: 0, notRestored: 0 };
  for (let start = 0; start < goals.length; start += BATCH) {
    const batch = goals.slice(start, start + BATCH).map((goal) => ({
      ...toOwnedBackupGoal(goal, owner),
      id: goal.id.toLowerCase(),
    }));
    const requested = new Set(batch.map((goal) => goal.id));
    const { data: result, error } = await supabase.from("research_goals")
      .upsert(batch, { onConflict: "id", ignoreDuplicates: true }).select("id");
    if (error || !Array.isArray(result)) throw new Error("Could not confirm the imported research goals.");
    const inserted = new Set(result.map(({ id }) => id).filter((id) => requested.has(id)));
    totals.imported += inserted.size;

    const unresolved = batch.map((goal) => goal.id).filter((id) => !inserted.has(id));
    if (!unresolved.length) continue;
    const { data: existing, error: readError } = await supabase.from("research_goals")
      .select("id").eq("user_id", owner).in("id", unresolved);
    if (readError || !Array.isArray(existing)) throw new Error("Could not confirm the remaining research goals.");
    const visible = new Set(existing.map(({ id }) => id));
    const preserved = unresolved.filter((id) => visible.has(id)).length;
    totals.skipped += preserved;
    // Do not infer or reveal why a row that the destination cannot see was not inserted.
    totals.notRestored += unresolved.length - preserved;
  }
  return totals;
}
