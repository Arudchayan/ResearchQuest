import { XP_DAILY_CAPS } from "./gamification";

export const ACTIVITIES = [
  ["create_note", "New notes"],
  ["create_paper", "New papers"],
  ["create_idea", "New ideas"],
  ["complete_task", "Completed tasks"],
  ["create_topic", "New topics"],
  ["complete_focus_session", "Focus sessions"],
] as const;

export type AllowanceEvent = { action: string; xp: number; local_day: string | null; created_at: string | null };

/**
 * Remaining credit per action, mirroring the server's rule: the cap minus the
 * larger of today's local-day total and the rolling 24 hour total.
 */
export function remainingAllowance(events: AllowanceEvent[], day: string, now: number): Map<string, number> {
  const since = now - 24 * 60 * 60 * 1000;
  const result = new Map<string, number>();
  for (const [action] of ACTIVITIES) {
    let today = 0;
    let rolling = 0;
    for (const event of events) {
      if (event.action !== action || !Number.isFinite(event.xp)) continue;
      if (event.local_day === day) today += event.xp;
      if (Date.parse(event.created_at ?? "") > since) rolling += event.xp;
    }
    result.set(action, Math.max(0, (XP_DAILY_CAPS[action] ?? 0) - Math.max(today, rolling)));
  }
  return result;
}
