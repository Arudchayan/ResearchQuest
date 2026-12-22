import { afterEach, describe, it, expect, vi } from "vitest";
import {
  dateInputValue,
  formatDueCaption,
  formatDueDate,
  isOverdue,
  parseDateInput,
  todayKey,
} from "../../utils/time";

const pad = (n: number) => String(n).padStart(2, "0");
const expectedKey = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

describe("todayKey", () => {
  it("returns the local calendar day in YYYY-MM-DD format", () => {
    const now = new Date(2026, 4, 9, 15, 30, 0);
    expect(todayKey(now)).toBe("2026-05-09");
  });

  it("pads a single-digit local year to four digits", () => {
    expect(todayKey(new Date("0004-02-29T12:00:00"))).toBe("0004-02-29");
  });

  it("matches the local day for an arbitrary instant", () => {
    const instant = new Date(2024, 0, 2, 3, 4, 5);
    expect(todayKey(instant)).toBe(expectedKey(instant));
  });

  it("rolls over exactly at local midnight (boundary lock)", () => {
    const justBefore = new Date(2026, 7, 20, 23, 59, 59, 999);
    const justAfter = new Date(2026, 7, 21, 0, 0, 0, 0);
    expect(todayKey(justBefore)).toBe("2026-08-20");
    expect(todayKey(justAfter)).toBe("2026-08-21");
    expect(todayKey(justAfter)).not.toBe(todayKey(justBefore));
  });

  it("stays on the local day across the UTC-midnight instant", () => {
    // At 2026-01-01T00:30:00Z a UTC-day key would already read 2026-01-01,
    // while local time west of UTC is still Dec 31. todayKey must follow the
    // device calendar, not UTC, so missions/XP roll over at local midnight.
    const utcMidnightPlus30m = new Date("2026-01-01T00:30:00.000Z");
    expect(todayKey(utcMidnightPlus30m)).toBe(expectedKey(utcMidnightPlus30m));
    expect(todayKey(utcMidnightPlus30m)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("defaults to now and is stable within the same day", () => {
    expect(todayKey()).toBe(expectedKey(new Date()));
  });
});

const DATE_ONLY_TODAY = "2026-09-28";
const localTodayNoon = () => new Date(2026, 8, 28, 12, 2, 0);
const expectedDueLabel = () =>
  new Date(2026, 8, 28).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });

describe("parseDateInput date-only local calendar", () => {
  it.each([
    "2027-02-30", "2027-02-29", "1900-02-29", "2027-04-31",
    "2027-00-01", "2027-13-01", "2027-01-00", "2027-01-32",
    "0000-01-01", "2027-2-03", "2027-02-3", " 2027-02-03 ",
  ])("rejects invalid calendar input %j", (input) => {
    expect(parseDateInput(input)).toBeNull();
  });

  it.each(["2028-02-29", "2000-02-29", "0001-01-01", "0004-02-29", "0099-12-31"])(
    "preserves the local fields of %s",
    (input) => {
      const parsed = parseDateInput(input)!;
      expect([parsed.getFullYear(), parsed.getMonth() + 1, parsed.getDate()])
        .toEqual(input.split("-").map(Number));
      expect([parsed.getHours(), parsed.getMinutes(), parsed.getSeconds(), parsed.getMilliseconds()])
        .toEqual([0, 0, 0, 0]);
    },
  );

  it("honors an explicit timestamp offset", () => {
    expect(parseDateInput("2028-02-29T23:30:00-08:00")?.toISOString())
      .toBe("2028-03-01T07:30:00.000Z");
  });

  it("parses YYYY-MM-DD as local midnight, not UTC", () => {
    const parsed = parseDateInput(DATE_ONLY_TODAY);
    expect(parsed).not.toBeNull();
    expect(parsed!.getFullYear()).toBe(2026);
    expect(parsed!.getMonth()).toBe(8);
    expect(parsed!.getDate()).toBe(28);
    expect(parsed!.getHours()).toBe(0);
    expect(parsed!.getMinutes()).toBe(0);
    expect(parsed!.getTime()).toBe(new Date(2026, 8, 28).getTime());
  });

  it("does not follow Date.parse UTC midnight for date-only strings", () => {
    const parsed = parseDateInput(DATE_ONLY_TODAY)!;
    const utcParsed = new Date(DATE_ONLY_TODAY);
    expect(utcParsed.toISOString()).toBe("2026-09-28T00:00:00.000Z");
    // East of UTC (and after local midnight on UTC hosts) the UTC-parsed
    // instant is already in the past at 12:02 local — the trap that made
    // Today tasks look overdue.
    expect(utcParsed.getTime() < localTodayNoon().getTime()).toBe(true);
    expect(parsed.getHours()).toBe(0);
    expect(parsed.getDate()).toBe(28);
  });
});

describe("formatDueDate / formatDueCaption", () => {
  it("formats a date-only due date without a time", () => {
    const label = formatDueDate(DATE_ONLY_TODAY);
    expect(label).toBe(expectedDueLabel());
    expect(label).not.toMatch(/\d{1,2}:\d{2}/);
    expect(label).not.toMatch(/\b(?:AM|PM)\b/i);
    expect(formatDueCaption(DATE_ONLY_TODAY)).toBe(`Due ${expectedDueLabel()}`);
    expect(formatDueCaption(undefined)).toBe("No due date");
    expect(formatDueCaption(null)).toBe("No due date");
    expect(formatDueCaption("")).toBe("No due date");
  });
});

describe("isOverdue local-date semantics", () => {
  it("compares early due years chronologically against later years", () => {
    expect(isOverdue("0004-02-29", new Date(2027, 0, 1))).toBe(true);
  });

  it("does not mark a date-only due of today as overdue at 12:02 local", () => {
    const now = localTodayNoon();
    expect(isOverdue(DATE_ONLY_TODAY, now)).toBe(false);
    expect(isOverdue(todayKey(now), now)).toBe(false);
  });

  it("marks a date-only due of yesterday as overdue", () => {
    expect(isOverdue("2026-09-27", localTodayNoon())).toBe(true);
  });

  it("treats missing or invalid due dates as not overdue", () => {
    expect(isOverdue(undefined, localTodayNoon())).toBe(false);
    expect(isOverdue(null, localTodayNoon())).toBe(false);
    expect(isOverdue("", localTodayNoon())).toBe(false);
    expect(isOverdue("not-a-date", localTodayNoon())).toBe(false);
  });
});

describe("due dates stored as UTC midnight", () => {
  afterEach(() => vi.unstubAllEnvs());

  // tasks.due_date is TIMESTAMPTZ: "2026-12-25" comes back as UTC midnight.
  it.each(["America/Los_Angeles", "UTC", "Asia/Tokyo"])("keeps the calendar day in %s", (zone) => {
    vi.stubEnv("TZ", zone);
    for (const stored of ["2026-12-25T00:00:00+00:00", "2026-12-25T00:00:00.000Z", "2026-12-25"]) {
      expect(todayKey(parseDateInput(stored)!)).toBe("2026-12-25");
      expect(dateInputValue(stored)).toBe("2026-12-25");
      expect(formatDueDate(stored)).toBe(formatDueDate("2026-12-25"));
      expect(isOverdue(stored, new Date(2026, 11, 25, 23, 0))).toBe(false);
      expect(isOverdue(stored, new Date(2026, 11, 26, 0, 30))).toBe(true);
    }
  });

  it("still treats a real time of day as an instant", () => {
    vi.stubEnv("TZ", "America/Los_Angeles");
    expect(todayKey(parseDateInput("2026-12-25T03:00:00+00:00")!)).toBe("2026-12-24");
  });

  it("gives a date input an empty value without a date", () => {
    expect(dateInputValue(null)).toBe("");
    expect(dateInputValue("nonsense")).toBe("");
  });
});
