import { todayKey } from "./time";

export const ACTIVITY_WEEKS = 12;

export interface ActivityLog {
  date: string;
  xp_earned: number | null;
}

function calendarDay(today: Date, offset: number) {
  const day = new Date(today);
  // Noon avoids ordinary local DST transitions; move by calendar date, not milliseconds.
  day.setHours(12, 0, 0, 0);
  day.setDate(day.getDate() + offset);
  return day;
}

export function activityBounds(today: Date, weeks = ACTIVITY_WEEKS) {
  return { first: todayKey(calendarDay(today, 1 - weeks * 7)), last: todayKey(today) };
}

function intensity(xp: number): 0 | 1 | 2 | 3 | 4 {
  if (xp === 0) return 0;
  if (xp < 25) return 1;
  if (xp < 50) return 2;
  if (xp < 100) return 3;
  return 4;
}

export function buildActivityGrid(logs: readonly ActivityLog[], today: Date, weeks = ACTIVITY_WEEKS) {
  const xpByDate = new Map(logs.map((row) => [row.date, Math.max(0, row.xp_earned ?? 0)]));
  const days = Array.from({ length: weeks * 7 }, (_, index) => {
    const date = calendarDay(today, index + 1 - weeks * 7);
    const key = todayKey(date);
    const xp = xpByDate.get(key) ?? 0;
    return { key, date, xp, level: intensity(xp) };
  });

  let run = 0;
  let longest = 0;
  let activeDays = 0;
  for (const { xp } of days) {
    run = xp > 0 ? run + 1 : 0;
    longest = Math.max(longest, run);
    if (xp > 0) activeDays++;
  }

  // An active streak can still be continued today if yesterday earned XP.
  let current = 0;
  for (let i = days.length - (days[days.length - 1]?.xp ? 1 : 2); i >= 0 && days[i].xp > 0; i--) {
    current++;
  }

  return { days, current, longest, activeDays };
}
