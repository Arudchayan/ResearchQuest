import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { FocusWeekBreakdown, focusCalendarWeeks, focusWeekTotals } from "../../components/insights/FocusWeekBreakdown";
import type { FocusInsightRow } from "../../utils/insights";

afterEach(cleanup);
const now = new Date(2026, 11, 25, 12);
const row = (date: Date, target_type: string | null, duration_seconds: number): FocusInsightRow => ({
  completed_at: date.toISOString(), target_type, target_id: null, duration_seconds,
});
const rows = [
  row(new Date(2026, 11, 14, 0), "paper", 3600),
  row(new Date(2026, 11, 20, 23, 59), "note", 750),
  row(new Date(2026, 11, 21, 0), "task", 1800),
  row(new Date(2026, 11, 25, 9), "freeform", 95),
  row(new Date(2026, 11, 25, 10), null, 60),
  row(new Date(2026, 11, 25, 11), "topic", 120),
  row(new Date(2026, 11, 26, 0), "note", 3600),
  row(new Date(2026, 11, 25, 12), "paper", -1),
  { ...row(now, "paper", 1000), completed_at: "invalid" },
];

it("lists Monday-based complete loaded weeks, clipping the latest week at today", () => {
  expect(focusCalendarWeeks(now, 4)).toEqual([
    { start: "2026-12-21", end: "2026-12-25", current: true },
    { start: "2026-12-14", end: "2026-12-20", current: false },
    { start: "2026-12-07", end: "2026-12-13", current: false },
    { start: "2026-11-30", end: "2026-12-06", current: false },
  ]);
  const sunday = focusCalendarWeeks(new Date(2026, 11, 27, 12), 4);
  expect(sunday[0]).toEqual({ start: "2026-12-21", end: "2026-12-27", current: true });
  expect(sunday).toHaveLength(4);
});

it("sums each session once, keeps unknown targets explicit, excludes invalid/future and adjacent-week records", () => {
  const weeks = focusCalendarWeeks(now, 4);
  expect(focusWeekTotals(rows, weeks[0]!)).toEqual({ seconds: { note: 0, paper: 0, task: 1800, freeform: 95, other: 180 }, total: 2075 });
  expect(focusWeekTotals(rows, weeks[1]!)).toEqual({ seconds: { note: 750, paper: 3600, task: 0, freeform: 0, other: 0 }, total: 4350 });
});

it("uses local instant dates, including exact UTC midnight and daylight-saving weeks", () => {
  const weeks = focusCalendarWeeks(new Date(2026, 10, 2, 12), 4);
  expect(weeks[1]).toEqual({ start: "2026-10-26", end: "2026-11-01", current: false });
  const instant = new Date("2026-11-02T00:00:00Z");
  const sameDay = instant.getDay() === 1 ? weeks[0]! : weeks[1]!;
  const differentDay = instant.getDay() === 1 ? weeks[1]! : weeks[0]!;
  expect(focusWeekTotals([row(instant, "note", 60)], sameDay).total).toBe(60);
  expect(focusWeekTotals([row(instant, "note", 60)], differentDay).total).toBe(0);
});

it("renders readable exact durations and switches week without mutating the supplied history", () => {
  const before = JSON.stringify(rows);
  render(<FocusWeekBreakdown rows={rows} now={now} range={4} />);
  const pane = within(screen.getByRole("region", { name: "Focus by calendar week" }));
  const select = pane.getByLabelText("Focus week");
  expect(select).toHaveValue("2026-12-21");
  expect(pane.getByRole("row", { name: "Tasks 30 min" })).toBeVisible();
  expect(pane.getByRole("row", { name: "Freeform 1 min 35 s" })).toBeVisible();
  expect(pane.getByRole("row", { name: "Other / unspecified 3 min" })).toBeVisible();
  expect(pane.getByRole("status")).toHaveTextContent("34 min 35 s total");
  select.focus();
  fireEvent.change(select, { target: { value: "2026-12-14" } });
  expect(select).toHaveFocus();
  expect(pane.getByRole("row", { name: "Papers 1 h" })).toBeVisible();
  expect(pane.getByRole("row", { name: "Notes 12 min 30 s" })).toBeVisible();
  expect(pane.getByRole("status")).toHaveTextContent("1 h 12 min 30 s total");
  expect(JSON.stringify(rows)).toBe(before);
});
