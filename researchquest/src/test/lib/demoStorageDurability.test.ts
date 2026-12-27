// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_RECOVERY_STORAGE_KEY, DEMO_TABLES_STORAGE_KEY } from "../../lib/demo";
import { clearPersistedDemoTables, demoSupabase, dismissDemoRecoveryNotice, getDemoStorageStatus, persistDemoTables, reloadDemoTablesFromStorage, resetDemoTablesToSeed } from "../../lib/demoSupabase";
import { DEMO_USER_ID } from "../../lib/demoData";

async function createNote(title: string) {
  return demoSupabase.from("notes").insert({ user_id: DEMO_USER_ID, title, markdown_body: "x" }).select("id").single();
}

beforeEach(() => {
  localStorage.clear();
  resetDemoTablesToSeed();
  clearPersistedDemoTables();
});
afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  resetDemoTablesToSeed();
  clearPersistedDemoTables();
});

describe("demo storage health (#953)", () => {
  it("reports in-memory-only changes when storage writes fail, and clears after a verified write", async () => {
    expect(getDemoStorageStatus()).toMatchObject({ degraded: false, modified: false });
    const setItem = vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });

    const created = await createNote("Unsaved note");
    expect(created.error).toBeNull();
    expect(getDemoStorageStatus()).toMatchObject({ degraded: true, modified: true });

    setItem.mockRestore();
    await createNote("Saved note");
    expect(getDemoStorageStatus().degraded).toBe(false);
    expect(localStorage.getItem(DEMO_TABLES_STORAGE_KEY)).toContain("Saved note");
  });

  it("treats a write that does not read back as degraded", () => {
    vi.spyOn(window.localStorage, "getItem").mockReturnValue(null);
    persistDemoTables();
    expect(getDemoStorageStatus().degraded).toBe(true);
  });

  it("notifies subscribers of the change", async () => {
    const { subscribeDemoStorage } = await import("../../lib/demoSupabase");
    const listener = vi.fn();
    const unsubscribe = subscribeDemoStorage(listener);
    await createNote("Listener note");
    expect(listener).toHaveBeenCalled();
    unsubscribe();
  });
});

describe("partly corrupted demo snapshots (#1056)", () => {
  it("keeps valid notes, excludes a malformed collection and preserves the original", async () => {
    await createNote("Keep me");
    const snapshot = JSON.parse(localStorage.getItem(DEMO_TABLES_STORAGE_KEY)!);
    snapshot.tasks = "not-an-array";
    snapshot.papers = [1, null];
    const raw = JSON.stringify(snapshot);
    localStorage.setItem(DEMO_TABLES_STORAGE_KEY, raw);

    expect(reloadDemoTablesFromStorage()).toBe(true);

    const notes = await demoSupabase.from("notes").select("title").eq("title", "Keep me");
    expect(notes.data).toHaveLength(1);
    const tasks = await demoSupabase.from("tasks").select("id");
    expect(Array.isArray(tasks.data)).toBe(true);
    expect(getDemoStorageStatus().recovered).toEqual(expect.arrayContaining(["tasks", "papers"]));
    expect(localStorage.getItem(DEMO_RECOVERY_STORAGE_KEY)).toBe(raw);

    dismissDemoRecoveryNotice();
    expect(getDemoStorageStatus().recovered).toEqual([]);
  });

  it("falls back to the seed, still preserving the original, when notes are unreadable", () => {
    localStorage.setItem(DEMO_TABLES_STORAGE_KEY, JSON.stringify({ notes: "broken" }));
    expect(reloadDemoTablesFromStorage()).toBe(false);
    expect(getDemoStorageStatus().recovered).toEqual(["workspace"]);
    expect(localStorage.getItem(DEMO_RECOVERY_STORAGE_KEY)).toBe(JSON.stringify({ notes: "broken" }));
  });

  it("asks before leaving, then removes the preserved original with the workspace", () => {
    localStorage.setItem(DEMO_TABLES_STORAGE_KEY, JSON.stringify({ notes: "broken" }));
    reloadDemoTablesFromStorage();
    expect(getDemoStorageStatus().modified).toBe(true);

    clearPersistedDemoTables();
    expect(localStorage.getItem(DEMO_RECOVERY_STORAGE_KEY)).toBeNull();
    expect(getDemoStorageStatus()).toEqual({ degraded: false, modified: false, recovered: [] });
  });
});
