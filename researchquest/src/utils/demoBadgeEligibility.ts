import { todayKey } from "./time";

type Row = Record<string, unknown>;
type Activity = { papers?: Row[]; notes?: Row[]; tasks?: Row[]; daily_logs?: Row[] };

/** Derive demo display state only. No award row, XP, or date is written. */
export function demoBadgeEligibility(data: Activity, owner: string, now = new Date()): string[] {
  const owned = (rows?: Row[]) => Array.isArray(rows) ? rows.filter((row) => row?.user_id === owner) : [];
  const papers = owned(data.papers);
  const days = new Set(owned(data.daily_logs).map((row) => row.date));
  const day = new Date(now);
  day.setHours(12, 0, 0, 0);
  // A streak is still current if the user has not logged anything today.
  if (!days.has(todayKey(day))) day.setDate(day.getDate() - 1);
  let streak = 0;
  while (streak < 7 && days.has(todayKey(day))) {
    streak++;
    day.setDate(day.getDate() - 1);
  }

  const earned: string[] = [];
  if (papers.length >= 1) earned.push("first_paper");
  if (streak >= 7) earned.push("research_streak_7");
  if (owned(data.notes).length >= 50) earned.push("note_master");
  if (owned(data.tasks).filter((row) => row.completed === true).length >= 25) earned.push("task_warrior");
  if (papers.filter((row) => typeof row.key_insights === "string" && row.key_insights.trim()).length >= 10)
    earned.push("insight_collector");
  return earned;
}
