import { useMemo, useState } from "react";
import { insightStart, type FocusInsightRow, type InsightRange } from "../../utils/insights";
import { todayKey } from "../../utils/time";

const TYPES = ["note", "paper", "task", "freeform", "other"] as const;
type FocusKind = typeof TYPES[number];
const LABELS: Record<FocusKind, string> = {
  note: "Notes", paper: "Papers", task: "Tasks", freeform: "Freeform", other: "Other / unspecified",
};
type Week = { start: string; end: string; current: boolean };

function monday(date: Date): Date {
  const start = new Date(date);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (start.getDay() + 6) % 7);
  return start;
}

/** The fetched rolling window can begin midweek. Do not advertise those missing days as zero. */
export function focusCalendarWeeks(now: Date, range: InsightRange): Week[] {
  const earliest = todayKey(insightStart(now, range));
  const currentDay = todayKey(now);
  const weeks: Week[] = [];
  const start = monday(now);
  while (todayKey(start) >= earliest) {
    const end = new Date(start);
    end.setDate(end.getDate() + 6);
    const current = weeks.length === 0;
    weeks.push({ start: todayKey(start), end: current ? currentDay : todayKey(end), current });
    start.setDate(start.getDate() - 7);
  }
  return weeks;
}

export function focusWeekTotals(rows: readonly FocusInsightRow[], week: Week) {
  const seconds: Record<FocusKind, number> = { note: 0, paper: 0, task: 0, freeform: 0, other: 0 };
  for (const row of rows) {
    // completed_at is an instant, not a task's date-only deadline. UTC midnight
    // must still be converted to the actual local calendar day.
    const completed = new Date(row.completed_at);
    if (!Number.isFinite(completed.getTime()) || !Number.isFinite(row.duration_seconds) || row.duration_seconds <= 0) continue;
    const day = todayKey(completed);
    if (day < week.start || day > week.end) continue;
    const kind = TYPES.find((type) => type === row.target_type) ?? "other";
    seconds[kind] += row.duration_seconds;
  }
  return { seconds, total: TYPES.reduce((sum, kind) => sum + seconds[kind], 0) };
}

function duration(seconds: number): string {
  const rounded = Math.round(seconds);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor(rounded % 3600 / 60);
  const remainder = rounded % 60;
  return [hours ? `${hours} h` : "", minutes ? `${minutes} min` : "", remainder ? `${remainder} s` : ""].filter(Boolean).join(" ") || "0 min";
}

export function FocusWeekBreakdown({ rows, now, range, refreshing = false }: {
  rows: readonly FocusInsightRow[] | null;
  refreshing?: boolean;
  now: Date;
  range: InsightRange;
}) {
  const weeks = useMemo(() => focusCalendarWeeks(now, range), [now, range]);
  const [selected, setSelected] = useState("");
  const explicit = weeks.find(({ start }) => start === selected);
  // Expired choices fall back to the current week and must not reappear later.
  if (selected && !explicit) setSelected("");
  const week = explicit ?? weeks[0]!;
  const totals = useMemo(() => rows ? focusWeekTotals(rows, week) : null, [rows, week]);
  if (!totals && !refreshing) return null;
  return (
    <section aria-label="Focus by calendar week" className="min-w-0 rounded-lg border border-border-subtle bg-bg-surface p-4">
      <h2 className="font-serif text-lg font-bold">Focus by calendar week</h2>
      <p className="mt-1 text-sm text-text-secondary">Completed sessions grouped by target type and local completion date. Only full weeks in the loaded range and this week through today.</p>
      <label className="mt-3 flex flex-wrap items-center gap-2 text-sm font-medium">
        Focus week
        <select value={week.start} onChange={(event) => setSelected(event.target.value)} className="min-h-10 min-w-0 max-w-full rounded border border-border-subtle bg-bg-surface px-2 text-text-primary focus-visible:outline-2 focus-visible:outline-focus">
          {weeks.map((item) => <option key={item.start} value={item.start}>{item.start} – {item.end}{item.current ? " (through today)" : ""}</option>)}
        </select>
      </label>
      {totals ? <>
        <p className="mt-3 text-sm text-text-secondary" role="status">{duration(totals.total)} total focus in selected week</p>
        <table className="mt-2 w-full text-sm text-left">
        <caption className="sr-only">Focus time by target type, {week.start} through {week.end}</caption>
        <thead><tr><th scope="col">Target</th><th scope="col" className="text-right">Time</th></tr></thead>
        <tbody>{TYPES.map((kind) => (
          <tr key={kind} className="border-t border-border-subtle">
            <th scope="row" className="py-1 font-normal">{LABELS[kind]}</th>
            <td className="py-1 text-right tabular-nums">{duration(totals.seconds[kind])}</td>
          </tr>
        ))}</tbody>
        </table>
      </> : <p className="mt-3 text-sm text-text-secondary" role="status">Loading focus history…</p>}
    </section>
  );
}
