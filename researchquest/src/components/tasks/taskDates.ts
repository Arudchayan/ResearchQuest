import { parseDateInput, todayKey } from "../../utils/time";

/** The local calendar day `days` after `now`, in date-input form. */
export function dayFromToday(days: number, now: Date = new Date()): string {
  return todayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + days));
}

export type Deadline = "none" | "past" | "today" | "tomorrow" | "later";

/** Where a deadline falls relative to the local calendar day. */
export function deadlineOf(dueDate: string | null | undefined, now: Date = new Date()): Deadline {
  const parsed = parseDateInput(dueDate);
  if (!parsed) return "none";
  const key = todayKey(parsed);
  const today = todayKey(now);
  if (key < today) return "past";
  if (key === today) return "today";
  return key === dayFromToday(1, now) ? "tomorrow" : "later";
}

/** The first Monday-to-Friday after today, in date-input form. */
export function nextWorkday(now: Date = new Date()): string {
  const toMonday: Record<number, number> = { 5: 3, 6: 2 }; // Friday, Saturday
  return dayFromToday(toMonday[now.getDay()] ?? 1, now);
}
