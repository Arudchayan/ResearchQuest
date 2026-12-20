import { ACHIEVEMENT_FOCUS_MIN_SECONDS, eligibleAchievements } from "./achievements";
import { todayKey } from "./time";

type Row = Record<string, unknown>;
type Activity = { papers?: Row[]; notes?: Row[]; tasks?: Row[]; daily_logs?: Row[]; focus_sessions?: Row[] };

/**
 * Derive demo display state only, with the same rules as the
 * grant_achievements RPC. No award row, XP, or date is written.
 */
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

  return eligibleAchievements({
    papers: papers.length,
    insight_papers: papers.filter((row) => typeof row.key_insights === "string" && row.key_insights.trim()).length,
    notes: owned(data.notes).length,
    tasks_completed: owned(data.tasks).filter((row) => row.completed === true).length,
    focus_sessions: owned(data.focus_sessions)
      .filter((row) => Number(row.duration_seconds) >= ACHIEVEMENT_FOCUS_MIN_SECONDS).length,
    active_days: days.size,
    streak,
  });
}
