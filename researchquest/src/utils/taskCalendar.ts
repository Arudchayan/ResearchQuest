import { dateInputValue } from "./time";
import type { Task } from "../types/database";

// TEXT escaping of RFC 5545 §3.3.11; other control characters are not allowed at all.
const escapeText = (value: string) => value
  .replace(/[\\;,]/g, "\\$&")
  .replace(/\r\n|\r|\n/g, "\\n")
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "");

/** Content lines are at most 75 octets; a continuation starts with one space. */
function fold(line: string): string {
  const encoder = new TextEncoder();
  let out = "";
  let size = 0;
  // Iterating by code point never splits a character.
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (size + bytes > 75) {
      out += "\r\n ";
      size = 1;
    }
    out += char;
    size += bytes;
  }
  return out;
}

const compact = (day: string) => day.replace(/-/g, "");

function dayAfter(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

/** One all-day event per dated task, on its local calendar day. Undated tasks are counted, not written. */
export function tasksToCalendar(tasks: readonly Task[], now: Date = new Date()): { content: string; events: number; undated: number } {
  const stamp = now.toISOString().replace(/[-:]|\.\d{3}/g, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//ResearchQuest//Tasks//EN", "CALSCALE:GREGORIAN"];
  let events = 0;
  for (const task of tasks) {
    const day = dateInputValue(task.due_date);
    if (!day) continue;
    events += 1;
    lines.push(
      "BEGIN:VEVENT",
      // Derived from the task, so importing again updates the event instead of adding one.
      `UID:task-${task.id}@researchquest`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${compact(day)}`,
      // The end date is exclusive.
      `DTEND;VALUE=DATE:${compact(dayAfter(day))}`,
      `SUMMARY:${escapeText(task.title)}`,
      ...(task.description ? [`DESCRIPTION:${escapeText(task.description)}`] : []),
      ...(task.category ? [`CATEGORIES:${escapeText(task.category)}`] : []),
      // A deadline does not make anyone busy all day.
      "TRANSP:TRANSPARENT",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return { content: lines.map(fold).join("\r\n") + "\r\n", events, undated: tasks.length - events };
}
