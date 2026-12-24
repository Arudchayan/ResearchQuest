import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearSearchPresets, deleteSearchPreset, readSearchPresets, saveSearchPreset, searchPresetsKey,
  type SearchPreset,
} from "../../lib/searchPresets";

const preset: SearchPreset = {
  name: "Methods review", query: "methods", type: "paper",
  topic: "topic-1", recent: true, yearFrom: "2020", yearTo: "",
};

describe("account-local saved workspace searches", () => {
  beforeEach(() => localStorage.clear());

  it("persists exact criteria without saving results and isolates accounts", () => {
    expect(saveSearchPreset("a", preset)).toEqual({ presets: [preset] });
    expect(readSearchPresets("a")).toEqual([preset]);
    expect(readSearchPresets("b")).toEqual([]);
    expect(readSearchPresets("")).toEqual([]);
    expect(saveSearchPreset("b", { ...preset, query: "separate" })).toEqual({
      presets: [{ ...preset, query: "separate" }],
    });
    expect(deleteSearchPreset("a", preset.name)).toEqual({ presets: [] });
    expect(localStorage.getItem(searchPresetsKey("a"))).toBeNull();
    expect(readSearchPresets("b")[0].query).toBe("separate");
  });

  it("does not overwrite duplicate names, silently truncate, or exceed the bound", () => {
    expect(saveSearchPreset("a", preset).error).toBeUndefined();
    expect(saveSearchPreset("a", { ...preset, name: " methods REVIEW " }).error).toMatch(/already saved/);
    expect(saveSearchPreset("a", { ...preset, query: "x".repeat(513) }).error).toBeDefined();
    expect(saveSearchPreset("", preset).error).toBeDefined();
    for (let i = 0; i < 9; i++) expect(saveSearchPreset("a", { ...preset, name: String(i) }).error).toBeUndefined();
    expect(saveSearchPreset("a", { ...preset, name: "extra" }).error).toMatch(/limit 10/);
    expect(readSearchPresets("a")).toHaveLength(10);
    expect(readSearchPresets("a")[0]).toEqual(preset);
  });

  it("rejects malformed stored criteria rather than broadening a scope", () => {
    localStorage.setItem(searchPresetsKey("a"), JSON.stringify([
      preset, { ...preset, name: "bad", type: "unknown" },
      { ...preset, name: "bad year", yearFrom: "20" },
      { ...preset, name: " bad " },
    ]));
    expect(readSearchPresets("a")).toEqual([preset]);
    localStorage.setItem(searchPresetsKey("a"), "{");
    expect(readSearchPresets("a")).toEqual([]);
  });

  it("reports denied writes and clears only the departing account", () => {
    saveSearchPreset("a", preset);
    saveSearchPreset("b", preset);
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    expect(saveSearchPreset("a", { ...preset, name: "other" }).error).toMatch(/unavailable/);
    spy.mockRestore();
    expect(readSearchPresets("a")).toEqual([preset]);
    expect(clearSearchPresets("a")).toBe(true);
    expect(localStorage.getItem(searchPresetsKey("a"))).toBeNull();
    expect(readSearchPresets("b")).toEqual([preset]);
  });
});
