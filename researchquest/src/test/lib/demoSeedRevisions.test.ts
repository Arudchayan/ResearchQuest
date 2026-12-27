import { afterEach, describe, expect, it, vi } from "vitest";
import { buildDemoTables } from "../../lib/demoData";

afterEach(() => vi.useRealTimers());

describe("demo seed revisions", () => {
  it.each([[0, 30], [6, 5], [9, 5], [15, 5]])("are all in the past at %i:%i", (hour, minute) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 26, hour, minute));
    // Every recorded moment, including nested stage history; due and publication dates are not revisions.
    const stamps = JSON.stringify(buildDemoTables(), (key, value) =>
      key === "published_at" ? undefined : (value as unknown),
    ).match(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/g);
    expect(stamps!.filter((stamp) => Date.parse(stamp) >= Date.now())).toEqual([]);
  });
});
