import { afterEach, describe, expect, it, vi } from "vitest";
import { buildDemoTables } from "../../lib/demoData";

afterEach(() => vi.useRealTimers());

describe("demo seed revisions", () => {
  it.each([0, 6, 9, 15])("are never newer than the clock at %i:05", (hour) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 26, hour, 5));
    const future = Object.values(buildDemoTables())
      .flat()
      .filter((row) => typeof row.updated_at === "string" && Date.parse(row.updated_at) > Date.now());
    expect(future).toEqual([]);
  });
});
