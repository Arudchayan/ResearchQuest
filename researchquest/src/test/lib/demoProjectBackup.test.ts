import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DEMO_USER_ID } from "../../lib/demoData";
import {
  demoSupabase, clearPersistedDemoTables, readDemoProjectBackupPair,
  reloadDemoTablesFromStorage, resetDemoTablesToSeed, restoreDemoProjectBackupPair,
} from "../../lib/demoSupabase";

beforeEach(() => {
  clearPersistedDemoTables();
  resetDemoTablesToSeed();
});
afterEach(() => {
  vi.restoreAllMocks();
  clearPersistedDemoTables();
  resetDemoTablesToSeed();
});

async function fixture() {
  const { data: project } = await demoSupabase.from("research_projects")
    .insert({ user_id: DEMO_USER_ID, name: "Follow up" }).select("id").single();
  await demoSupabase.from("research_milestones").insert({
    user_id: DEMO_USER_ID, project_id: (project as { id: string }).id, title: "Save completed", completed: true,
  });
  const pair = readDemoProjectBackupPair();
  clearPersistedDemoTables();
  resetDemoTablesToSeed();
  return pair;
}

it("restores generated demo IDs and parent links once, preserving the seed and surviving reload", async () => {
  const pair = await fixture();
  expect(restoreDemoProjectBackupPair(pair)).toEqual({ imported: 2, skipped: 3 });
  expect(restoreDemoProjectBackupPair(pair)).toEqual({ imported: 0, skipped: 5 });
  expect(reloadDemoTablesFromStorage()).toBe(true);
  expect(readDemoProjectBackupPair()).toEqual(pair);
});

it("does not restore either collection when storage cannot save the pair", async () => {
  const pair = await fixture();
  const before = readDemoProjectBackupPair();
  vi.spyOn(localStorage, "setItem").mockImplementationOnce(() => { throw new Error("quota"); });
  expect(() => restoreDemoProjectBackupPair(pair)).toThrow("quota");
  expect(readDemoProjectBackupPair()).toEqual(before);
});
