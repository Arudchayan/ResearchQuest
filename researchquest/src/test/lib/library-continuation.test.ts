import { afterEach, expect, it, vi } from "vitest";
import { DEMO_TABLES_STORAGE_KEY } from "../../lib/demo";
import { clearPersistedDemoTables, demoSupabase, reloadDemoTablesFromStorage, resetDemoTablesToSeed } from "../../lib/demoSupabase";
import { buildDemoTables } from "../../lib/demoData";
import { listWithGatewayFallback, selectLibraryItem, selectLibraryRows } from "../../lib/apiGateway";
import { handleEntityRoute } from "../../../../supabase/functions/api/routes/entities.ts";
import {
  compareNewestLibraryRows, continuationAfterPage, libraryContinuationFilter, mergeLibraryPage, type LibraryContinuation,
} from "../../lib/libraryContinuation";

vi.mock("../../lib/supabase", async () => ({
  isDemoMode: false,
  supabase: (await import("../../lib/demoSupabase")).demoSupabase,
}));
vi.mock("../../../../supabase/functions/api/_shared/auth.ts", () => ({
  requireScopes: () => null, writeAudit: vi.fn(),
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

it.each(["gateway", "direct"] as const)("keeps unseen rows after deletion and a deep link using %s", async source => {
  const owner = "continuation-fixture";
  const ids = Array.from({ length: 103 }, (_, i) => `note-${String(i + 1).padStart(4, "0")}`);
  const timestamp = "2026-01-01T00:00:00.000Z";
  const fixture = buildDemoTables();
  fixture.notes = ids.map(id => ({ id, user_id: owner, title: id, updated_at: timestamp }));
  fixture.notes.push({ id: "note-0103-foreign", user_id: "other-owner", title: "Foreign", updated_at: timestamp });
  localStorage.setItem(DEMO_TABLES_STORAGE_KEY, JSON.stringify(fixture));
  expect(reloadDemoTablesFromStorage()).toBe(true);
  const ctx = { userId: owner, supabaseAdmin: demoSupabase } as unknown as Parameters<typeof handleEntityRoute>[0];
  const transport = vi.fn(async (url: string) => {
    if (source === "direct") throw new TypeError("offline");
    const response = await handleEntityRoute(ctx, new Request(url), "/notes", {});
    if (!response) throw new Error("Expected Notes Edge response");
    return response;
  });
  const directPage = vi.fn(async (after?: LibraryContinuation) => {
    const { data, error } = await selectLibraryRows("notes", owner, { limit: 100, after });
    if (error) throw error;
    return (data ?? []) as LibraryContinuation[];
  });
  const initial = await listWithGatewayFallback<LibraryContinuation>("notes",
    { baseUrl: "https://fixture.invalid", accessToken: "fixture", fetchFn: transport, limit: 100 },
    directPage);
  expect(initial.source).toBe(source);
  expect(initial.data.map(row => row.id)).toEqual(ids.slice(0, 100));
  expect(transport).toHaveBeenCalledTimes(1);
  expect(directPage).toHaveBeenCalledTimes(source === "direct" ? 1 : 0);
  const linked = await selectLibraryItem<LibraryContinuation>("notes", owner, ids[102]);
  expect(linked.data?.id).toBe(ids[102]);
  const shown = [...initial.data.slice(1), linked.data!];
  const deleted = await demoSupabase.from("notes").delete().eq("user_id", owner).eq("id", ids[0]);
  expect(deleted.error).toBeNull();
  const after = continuationAfterPage(initial.data, 100);
  expect(after?.id).toBe(ids[99]);
  const next = await directPage(after!);
  expect(next.map(row => row.id)).toEqual(ids.slice(100));
  expect(mergeLibraryPage(shown, next).map(row => row.id)).toEqual(ids.slice(1));
  expect(continuationAfterPage(next, 100)).toBeNull();
  expect(directPage).toHaveBeenCalledTimes(source === "direct" ? 2 : 1);
});
