import { beforeEach, expect, it, vi } from "vitest";
import { focusExportRange, readFocusExport } from "../../components/focus/focusHistoryExportData";

const { calls, replies, from } = vi.hoisted(() => {
  const calls: Record<string, unknown>[] = [];
  const replies: { data: unknown; count: number | null; error: Error | null }[] = [];
  const from = vi.fn((table: string) => {
    const call: Record<string, unknown> = { table };
    const query = {
      select(columns: string, options: unknown) { call.columns = columns; call.options = options; return query; },
      eq(column: string, value: unknown) { call[column] = value; return query; },
      gte(column: string, value: unknown) { call["gte:" + column] = value; return query; },
      lt(column: string, value: unknown) { call["lt:" + column] = value; return query; },
      order(column: string) { call.order = column; return query; },
      async range(first: number, last: number) { call.range = [first, last]; calls.push(call); return replies.shift(); },
    };
    return query;
  });
  return { calls, replies, from };
});
vi.mock("../../lib/supabase", () => ({ supabase: { from } }));

const range = focusExportRange("2026-03-28", "2026-03-29")!;
const row = { id: "a", user_id: "owner-a", duration_seconds: 1500, target_type: "paper", completed_at: range.start, target_id: "private-target" };
const ok = (data: unknown, count: number) => ({ data, count, error: null });
beforeEach(() => { calls.length = 0; replies.length = 0; from.mockClear(); });

it("uses inclusive local dates and exclusive next midnight, rejecting invalid dates", () => {
  expect(range.start).toBe(new Date(2026, 2, 28).toISOString());
  expect(range.end).toBe(new Date(2026, 2, 30).toISOString());
  expect(focusExportRange("2026-02-30", "2026-03-01")).toBeNull();
  expect(focusExportRange("2026-03-30", "2026-03-29")).toBeNull();
  expect(focusExportRange("", "2026-03-29")).toBeNull();
  expect(focusExportRange("2026-10-25", "2026-10-25")?.end).toBe(new Date(2026, 9, 26).toISOString());
});

it("reads all owner-scoped pages, preserves seconds and ISO dates, omits private fields", async () => {
  replies.push(ok([row], 2), ok([{ ...row, id: "b", target_type: null, completed_at: new Date(Date.parse(range.end) - 1).toISOString() }], 2));
  const rows = await readFocusExport("owner-a", range, new AbortController().signal);
  expect(rows).toEqual([
    { id: "a", duration_seconds: 1500, target_type: "paper", completed_at: range.start },
    { id: "b", duration_seconds: 1500, target_type: null, completed_at: new Date(Date.parse(range.end) - 1).toISOString() },
  ]);
  expect(calls.map(call => call.range)).toEqual([[0, 499], [1, 500]]);
  expect(calls.every(call => call.user_id === "owner-a" && call["gte:completed_at"] === range.start && call["lt:completed_at"] === range.end)).toBe(true);
});

it.each([
  [{ ...row, user_id: "owner-b" }, "foreign owner"],
  [{ ...row, completed_at: range.end }, "exclusive end"],
  [{ ...row, completed_at: "invalid" }, "invalid ISO"],
  [{ ...row, duration_seconds: -1 }, "negative duration"],
])("refuses an invalid row (%j: %s), even if returned by the backend", async (invalid) => {
  replies.push(ok([invalid], 1));
  await expect(readFocusExport("owner-a", range, new AbortController().signal)).rejects.toThrow();
});

it("does not return partial results after a short or changed second page", async () => {
  replies.push(ok([row], 2), ok([], 2));
  await expect(readFocusExport("owner-a", range, new AbortController().signal)).rejects.toThrow();
  replies.push(ok([row], 2), ok([{ ...row, id: "b" }], 3));
  await expect(readFocusExport("owner-a", range, new AbortController().signal)).rejects.toThrow();
  replies.push(ok([row], 2), ok([row], 2));
  await expect(readFocusExport("owner-a", range, new AbortController().signal)).rejects.toThrow();
});

it("does not query after cancellation; empty authorized range is genuinely empty", async () => {
  const aborted = new AbortController(); aborted.abort();
  await expect(readFocusExport("owner-a", range, aborted.signal)).rejects.toThrow();
  expect(calls).toHaveLength(0);
  replies.push(ok([], 0));
  await expect(readFocusExport("owner-a", range, new AbortController().signal)).resolves.toEqual([]);
});
