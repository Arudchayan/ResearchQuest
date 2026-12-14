import { supabase } from "./supabase";
import type { ResearchGoal, ResearchGoalStatus } from "../types/database";
import { prepareResearchGoal, type ResearchGoalInput } from "../utils/researchGoals";

const GOALS_TABLE = "research_goals";
const PAGE_SIZE = 500;

function requireOwner(userId: string) {
  if (!userId) throw new Error("Sign in to manage research goals.");
}

export async function readResearchGoals(userId: string): Promise<ResearchGoal[]> {
  requireOwner(userId);
  const goals: ResearchGoal[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await supabase
      .from(GOALS_TABLE)
      .select("id,user_id,title,description,target_date,target_value,progress,status,progress_source,created_at,updated_at")
      .eq("user_id", userId)
      .order("id", { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);
    if (error?.code === "PGRST205" || error?.code === "42703" || error?.code === "PGRST204") {
      throw new Error("Research goals aren’t ready on this workspace yet.");
    }
    if (error || !data) throw new Error("Could not load research goals.");
    for (const row of data as ResearchGoal[]) {
      // Earlier schema revisions allowed null for fields with defaults.
      goals.push({
        ...row,
        progress: row.progress ?? 0,
        target_value: row.target_value ?? 100,
        status: row.status ?? "active",
        created_at: row.created_at ?? row.updated_at ?? "",
        updated_at: row.updated_at ?? row.created_at ?? "",
      });
    }
    if (data.length < PAGE_SIZE) return goals;
  }
}

export async function saveResearchGoal(
  userId: string,
  input: ResearchGoalInput,
  id?: string,
): Promise<ResearchGoal> {
  requireOwner(userId);
  const result = prepareResearchGoal(input);
  if (result.error !== undefined) throw new Error(result.error);
  const updated_at = new Date().toISOString();
  const query = supabase.from(GOALS_TABLE);
  const write = id
    ? query.update({ ...result.fields, updated_at }).eq("id", id).eq("user_id", userId)
    : query.insert({ ...result.fields, id: crypto.randomUUID(), user_id: userId, status: "active", created_at: updated_at, updated_at });
  const { data, error } = await write.select("*").single();
  if (error || !data) throw new Error("Could not save the research goal.");
  return data as ResearchGoal;
}

export async function setResearchGoalStatus(
  userId: string,
  id: string,
  status: ResearchGoalStatus,
): Promise<ResearchGoal> {
  requireOwner(userId);
  const { data, error } = await supabase
    .from(GOALS_TABLE)
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", userId)
    .select("*")
    .single();
  if (error || !data) throw new Error("Could not change the research goal status.");
  return data as ResearchGoal;
}

export async function removeResearchGoal(userId: string, id: string): Promise<ResearchGoal> {
  requireOwner(userId);
  const { data, error } = await supabase
    .from(GOALS_TABLE)
    .delete()
    .eq("id", id)
    .eq("user_id", userId)
    .select("*")
    .single();
  if (error || !data) throw new Error("Could not delete the research goal.");
  return data as ResearchGoal;
}

export async function restoreResearchGoal(userId: string, goal: ResearchGoal): Promise<ResearchGoal> {
  requireOwner(userId);
  if (goal.user_id !== userId) throw new Error("This goal belongs to another account.");
  const inserted = await supabase
    .from(GOALS_TABLE)
    .upsert(goal, { onConflict: "id", ignoreDuplicates: true })
    .select("*")
    .maybeSingle();
  if (inserted.error) throw new Error("Could not restore the research goal.");
  if (inserted.data) return inserted.data as ResearchGoal;

  // A retried Undo may find the goal already restored. Do not overwrite later edits.
  const existing = await supabase.from(GOALS_TABLE).select("*")
    .eq("id", goal.id).eq("user_id", userId).maybeSingle();
  if (existing.error || !existing.data) throw new Error("Could not restore the research goal.");
  return existing.data as ResearchGoal;
}
