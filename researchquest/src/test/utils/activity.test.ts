import { describe, expect, it } from "vitest";
import { activityBounds, buildActivityGrid } from "../../utils/activity";

const logs = (...dates: string[]) => dates.map((date) => ({ date, xp_earned: 30 }));

describe("buildActivityGrid", () => {
  it("fills exactly 84 days inclusive and ignores out-of-window and future logs", () => {
    const today = new Date(2026, 2, 30, 23, 59);
    expect(activityBounds(today)).toEqual({ first: "2026-01-06", last: "2026-03-30" });
    const result = buildActivityGrid(logs("2026-01-05", "2026-03-31"), today);
    expect(result.days).toHaveLength(84);
    expect(result.days[0].key).toBe("2026-01-06");
    expect(result.days.at(-1)?.key).toBe("2026-03-30");
    expect(result.days.every((day) => day.xp === 0 && day.level === 0)).toBe(true);
    expect(result).toMatchObject({ activeDays: 0, longest: 0, current: 0 });
  });

  it.each([
    [new Date(2026, 2, 30, 0, 15), "2026-03-28", "2026-03-29", "2026-03-30"],
    [new Date(2026, 9, 26, 23, 58), "2026-10-24", "2026-10-25", "2026-10-26"],
  ])("uses consecutive local days across the DST weekend ending %s", (today, first, second, third) => {
    const result = buildActivityGrid(logs(first, second, third), today, 1);
    expect(result.days.slice(-3).map((day) => day.key)).toEqual([first, second, third]);
    expect(result).toMatchObject({ activeDays: 3, longest: 3, current: 3 });
  });

  it("keeps yesterday's streak alive today but breaks it after a missed day", () => {
    const rows = logs("2026-03-24", "2026-03-25", "2026-03-26", "2026-03-28", "2026-03-29");
    expect(buildActivityGrid(rows, new Date(2026, 2, 30))).toMatchObject({
      activeDays: 5, longest: 3, current: 2,
    });
    expect(buildActivityGrid(rows, new Date(2026, 2, 31))).toMatchObject({
      activeDays: 5, longest: 3, current: 0,
    });
  });

  it("exposes the five levels and treats null or negative XP as no activity", () => {
    const xp = [null, -1, 1, 25, 50, 99, 100];
    const rows = xp.map((xp_earned, i) => ({ date: `2026-03-${24 + i}`, xp_earned }));
    const result = buildActivityGrid(rows, new Date(2026, 2, 30), 1);
    expect(result.days.map((day) => day.level)).toEqual([0, 0, 1, 2, 3, 3, 4]);
    expect(result).toMatchObject({ activeDays: 5, longest: 5, current: 5 });
  });
});
