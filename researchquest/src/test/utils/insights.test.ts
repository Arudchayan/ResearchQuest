import { describe, expect, it } from "vitest";
import { aggregateInsights, insightStart, type FocusInsightRow } from "../../utils/insights";
import { todayKey } from "../../utils/time";

const now = new Date(2026, 10, 8, 12);
const empty = { papers: [], notes: [], ideas: [], tasks: [], topics: [], focus: [] };
const row = (completed_at: string, duration_seconds: number, topicIds?: string[]): FocusInsightRow => ({
  completed_at, duration_seconds, target_type: "paper", target_id: "paper-a", topicIds,
});

describe("aggregateInsights", () => {
  it("returns zero-filled buckets and an empty top-five for a blank workspace", () => {
    const result = aggregateInsights(empty, 12, now);
    expect(result.week).toHaveLength(12);
    expect(result.month).toHaveLength(12);
    expect(result.week.every((week) => Object.entries(week).every(([key, value]) => key === "label" || value === 0))).toBe(true);
    expect(result.status.map(({ label, value }) => [label, value])).toEqual([
      ["To Read", 0], ["Reading", 0], ["Read", 0],
    ]);
    expect(result.focusTopics).toEqual([]);
  });

  it("uses inclusive local calendar boundaries across a DST transition", () => {
    const makeDate = (day: number, hours = 0) => new Date(2026, 9, day, hours).toISOString();
    expect(todayKey(insightStart(now, 4))).toBe("2026-10-12");
    const results = aggregateInsights({ ...empty, notes: [
      "2026-10-11", makeDate(12), makeDate(18, 23), makeDate(19),
      makeDate(25, 23), makeDate(26), "2026-11-08", "2026-11-09", "invalid",
    ].map((created_at) => ({ created_at })) }, 4, now);
    expect(results.week.map(({ label, notes }) => [label, notes])).toEqual([
      ["2026-10-12", 2], ["2026-10-19", 2], ["2026-10-26", 1], ["2026-11-02", 1],
    ]);
  });

  it("preserves a twelve-month paper range and current statuses/stages independently of the weekly range", () => {
    const result = aggregateInsights({
      ...empty,
      papers: [
        { status: "Read", created_at: "2025-11-30" },
        { status: "Reading", created_at: "2025-12-01" },
        { status: "To Read", created_at: "2026-11-08" },
        { status: "To Read", created_at: "2026-11-09" },
      ],
      ideas: [{ stage: "Supported", created_at: "2026-10-12" }, { stage: "Seed", created_at: "2026-11-08" }],
      tasks: [{ completed: true, updated_at: "2026-11-08" }, { completed: false, updated_at: "2026-11-08" }],
    }, 4, now);
    expect(result.month[0]).toEqual({ label: "2025-12", value: 1 });
    expect(result.month.at(-1)).toEqual({ label: "2026-11", value: 1 });
    expect(result.month.reduce((sum, month) => sum + month.value, 0)).toBe(2);
    expect(result.status.map(({ value }) => value)).toEqual([2, 1, 1]);
    expect(result.stages.map(({ value }) => value)).toEqual([1, 0, 1, 0]);
    expect(result.week[0].ideas).toBe(1);
    expect(result.week.at(-1)).toMatchObject({ tasks: 1, ideas: 1 });
  });

  it("ranks five topics, does not multiply weekly minutes, and ignores unknown and out-of-window links", () => {
    const names = ["a", "b", "c", "d", "e", "f"];
    const result = aggregateInsights({
      ...empty,
      topics: names.map((id) => ({ id, name: id.toUpperCase() })),
      focus: [
        row("2026-11-08", 120, ["a", "b", "unknown"]),
        row("2026-11-08", 60, ["a", "c", "d", "e", "f"]),
        row("2026-11-07", 30),
        row("2026-11-07", -1, ["f"]),
        row("2026-11-09", 1000, ["f"]),
        row("2026-10-11", 1000, ["f"]),
      ],
    }, 4, now);
    expect(result.week.at(-1)?.focusSeconds).toBe(210);
    expect(result.focusTopics.map(({ id, seconds }) => [id, seconds])).toEqual([
      ["a", 180], ["b", 120], ["c", 60], ["d", 60], ["e", 60],
    ]);
  });

  it("aggregates 10,000 rows in under 50 ms of CPU time", () => {
    const focus = Array.from({ length: 10_000 }, () => row("2026-11-05T12:00:00.000Z", 60, ["a"]));
    const data = { ...empty, focus, topics: [{ id: "a", name: "A" }] };
    aggregateInsights(data, 52, now);
    // Exclude time when the runner schedules another worker instead of this one.
    const start = process.cpuUsage();
    const result = aggregateInsights(data, 52, now);
    const { user, system } = process.cpuUsage(start);
    expect(result.week.at(-1)?.focusSeconds).toBe(600_000);
    expect(user + system).toBeLessThan(50_000);
  });
});
