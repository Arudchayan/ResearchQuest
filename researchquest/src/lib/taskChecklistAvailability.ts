import { isDemoMode, supabase } from "./supabase";

/** A zero-row projection checks the running schema, including an empty account. */
export async function taskChecklistAvailable(userId: string): Promise<boolean> {
  if (isDemoMode) return true;
  try {
    const { error } = await supabase.from("tasks")
      .select("subtasks", { head: true })
      .eq("user_id", userId)
      .limit(0);
    return !error;
  } catch {
    return false;
  }
}
