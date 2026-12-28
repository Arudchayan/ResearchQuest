import { afterEach, expect, it, vi } from "vitest";
import { DEMO_TABLES_STORAGE_KEY } from "../../lib/demo";
import { clearPersistedDemoTables, demoSupabase, reloadDemoTablesFromStorage, resetDemoTablesToSeed } from "../../lib/demoSupabase";
import { buildDemoTables } from "../../lib/demoData";
import { selectLibraryItem, selectLibraryRows } from "../../lib/libraryQueries";
import {
  compareNewestLibraryRows, continuationAfterPage, libraryContinuationFilter, mergeLibraryPage, type LibraryContinuation,
} from "../../lib/libraryContinuation";

vi.mock("../../lib/supabase", async () => ({
  isDemoMode: false,
  supabase: (await import("../../lib/demoSupabase")).demoSupabase,
}));

afterEach(() => {
  resetDemoTablesToSeed();
  clearPersistedDemoTables();
});

it("preserves microseconds and orders tied and null timestamps by ID", () => {
  const timestamp = "2026-01-01T00:00:00.123456+00:00";
  expect(libraryContinuationFilter({ id: "row-001", updated_at: timestamp }))
    .toContain(`and(updated_at.eq."${timestamp}",id.gt."row-001")`);
  expect(libraryContinuationFilter({ id: "row-001", updated_at: null }))
    .toBe('and(updated_at.is.null,id.gt."row-001")');
  expect([
    { id: "two", updated_at: timestamp }, { id: "missing", updated_at: null },
    { id: "one", updated_at: "2026-01-01T03:00:00.123456+03:00" },
    { id: "older", updated_at: "2026-01-01T00:00:00.123455Z" },
  ].sort(compareNewestLibraryRows).map(row => row.id)).toEqual(["one", "two", "older", "missing"]);
  expect(() => libraryContinuationFilter({ id: "bad value", updated_at: null })).toThrow();
});

it("keeps unseen rows after deletion and a deep link", async () => {
  const owner = "continuation-fixture";
  const ids = Array.from({ length: 103 }, (_, i) => `note-${String(i + 1).padStart(4, "0")}`);
  const timestamp = "2026-01-01T00:00:00.000Z";
  const fixture = buildDemoTables();
  fixture.notes = ids.map(id => ({ id, user_id: owner, title: id, updated_at: timestamp }));
  fixture.notes.push({ id: "note-0103-foreign", user_id: "other-owner", title: "Foreign", updated_at: timestamp });
  localStorage.setItem(DEMO_TABLES_STORAGE_KEY, JSON.stringify(fixture));
  expect(reloadDemoTablesFromStorage()).toBe(true);
  const readPage = async (after?: LibraryContinuation) => {
    const { data, error } = await selectLibraryRows("notes", owner, after);
    if (error) throw error;
    return (data ?? []) as LibraryContinuation[];
  };
  const first = await readPage();
  expect(first.map(row => row.id)).toEqual(ids.slice(0, 100));
  const linked = await selectLibraryItem<LibraryContinuation>("notes", owner, ids[102]);
  expect(linked.data?.id).toBe(ids[102]);
  const shown = [...first.slice(1), linked.data!];
  const deleted = await demoSupabase.from("notes").delete().eq("user_id", owner).eq("id", ids[0]);
  expect(deleted.error).toBeNull();
  const after = continuationAfterPage(first, 100);
  expect(after?.id).toBe(ids[99]);
  const next = await readPage(after!);
  expect(next.map(row => row.id)).toEqual(ids.slice(100));
  expect(mergeLibraryPage(shown, next).map(row => row.id)).toEqual(ids.slice(1));
  expect(continuationAfterPage(next, 100)).toBeNull();
});
