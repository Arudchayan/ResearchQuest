import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearSearchPresets, deleteSearchPreset, readSearchPresets, saveSearchPreset, searchPresetsKey,
  type NewSearchPreset,
} from "../../lib/searchPresets";

const preset: NewSearchPreset = {
  name: "Methods review", query: "methods", type: "paper",
  topic: "topic-1", recent: true, yearFrom: "2020", yearTo: "",
};

describe("account-local saved workspace searches", () => {
  beforeEach(() => localStorage.clear());

  it("persists exact criteria without saving results and isolates accounts", () => {
    const saved = saveSearchPreset("a", preset).presets!;
    expect(saved).toEqual([{ ...preset, id: expect.any(String) }]);
    expect(readSearchPresets("a")).toEqual(saved);
    expect(readSearchPresets("b")).toEqual([]);
    expect(readSearchPresets("")).toEqual([]);
    expect(saveSearchPreset("b", { ...preset, query: "separate" })).toEqual({
      presets: [{ ...preset, query: "separate", id: expect.any(String) }],
    });
    expect(deleteSearchPreset("a", saved[0].id)).toEqual({ presets: [] });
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
    expect(readSearchPresets("a")[0]).toMatchObject(preset);
  });

  it("rejects malformed stored criteria rather than broadening a scope", () => {
    const saved = { ...preset, id: "original" };
    localStorage.setItem(searchPresetsKey("a"), JSON.stringify([
      saved, { ...saved, id: "2", name: "bad", type: "unknown" },
      { ...saved, id: "3", name: "bad year", yearFrom: "20" },
      { ...saved, id: "4", name: " bad " },
      { ...preset, name: "no id" }, { ...saved, name: "duplicate id" },
    ]));
    expect(readSearchPresets("a")).toEqual([saved]);
    localStorage.setItem(searchPresetsKey("a"), "{");
    expect(readSearchPresets("a")).toEqual([]);
  });

  it("reports denied writes and clears only the departing account", () => {
    const saved = saveSearchPreset("a", preset).presets!;
    const other = saveSearchPreset("b", preset).presets!;
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    expect(saveSearchPreset("a", { ...preset, name: "other" }).error).toMatch(/unavailable/);
    spy.mockRestore();
    expect(readSearchPresets("a")).toEqual(saved);
    expect(clearSearchPresets("a")).toBe(true);
    expect(localStorage.getItem(searchPresetsKey("a"))).toBeNull();
    expect(readSearchPresets("b")).toEqual(other);
  });
  it("never deletes a replacement with the same label", () => {
    const original = saveSearchPreset("a", preset).presets![0];
    deleteSearchPreset("a", original.id);
    const replacement = saveSearchPreset("a", { ...preset, query: "new criteria" }).presets![0];
    expect(replacement.id).not.toBe(original.id);
    expect(deleteSearchPreset("a", original.id).error).toMatch(/no longer available/);
    expect(readSearchPresets("a")).toEqual([replacement]);
  });

  it("does not claim success for silent storage write or removal failures", () => {
    const saved = saveSearchPreset("a", preset).presets!;
    const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {});
    expect(saveSearchPreset("a", { ...preset, name: "other" }).error).toMatch(/unavailable/);
    set.mockRestore();
    const remove = vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {});
    expect(deleteSearchPreset("a", saved[0].id).error).toMatch(/unavailable/);
    expect(clearSearchPresets("a")).toBe(false);
    remove.mockRestore();
    expect(readSearchPresets("a")).toEqual(saved);
  });
});
