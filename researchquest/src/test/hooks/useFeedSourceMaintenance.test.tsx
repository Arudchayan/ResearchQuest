import { useState } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import "../mocks/supabase";
import { mockSupabaseClient } from "../mocks/supabase";
import { useFeedSourceMaintenance } from "../../hooks/useFeedSourceMaintenance";
import { useFeedSources } from "../../hooks/useFeedSources";
import type { FeedSource } from "../../types/database";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const initial: FeedSource = {
  id: "source", user_id: "owner-a", name: "Feed", kind: "rss", enabled: true,
  config: { url: "https://first.example/feed", detail: "keep" },
  created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z",
};

function held<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

function fixture() {
  let db: FeedSource | null = structuredClone(initial);
  let writeGate: Promise<void> | undefined;
  const writes: Array<{ patch: Partial<FeedSource>; predicates: Record<string, unknown> }> = [];
  const from = vi.fn(() => {
    let patch: Partial<FeedSource> = {};
    const predicates: Record<string, unknown> = {};
    const query = {
      update(next: Partial<FeedSource>) { patch = next; return query; },
      eq(key: string, value: unknown) { predicates[key] = value; return query; },
      is(key: string, value: unknown) { predicates[key] = value; return query; },
      select() { return query; },
      async single() {
        writes.push({ patch, predicates });
        if (writeGate) await writeGate;
        const row = db;
        if (!row || !Object.entries(predicates).every(([key, value]) => row[key as keyof FeedSource] === value)) {
          return { data: null, error: { message: "No matching revision" } };
        }
        db = { ...row, ...patch, updated_at: new Date(Date.parse(row.updated_at) + 1000).toISOString() };
        return { data: db, error: null };
      },
    };
    return query;
  });
  mockSupabaseClient.from.mockImplementation(from);
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  const hook = renderHook(({ owner }: { owner: string | undefined }) => {
    const [sources, setSources] = useState([structuredClone(initial)]);
    const [busy, setBusy] = useState<string | null>(null);
    return { ...useFeedSourceMaintenance(owner, sources, setSources, setBusy), sources, setSources, busy };
  }, { initialProps: { owner: "owner-a" as string | undefined } });
  return { ...hook, writes, fetchMock, setDb: (row: FeedSource | null) => { db = row; },
    db: () => db, holdWrite: (promise: Promise<void>) => { writeGate = promise; } };
}
type Fixture = ReturnType<typeof fixture>;
function start(f: Fixture) {
  const probe = held<Response>();
  f.fetchMock.mockReturnValueOnce(probe.promise);
  let result!: ReturnType<Fixture["result"]["current"]["checkSource"]>;
  act(() => { result = f.result.current.checkSource("source"); });
  return { probe, result };
}
async function settle(op: ReturnType<typeof start>) {
  let value: unknown;
  await act(async () => { op.probe.resolve({ type: "opaque" } as Response); value = await op.result; });
  return value;
}

describe("Feed source connection revision fence", () => {
  beforeEach(() => { vi.clearAllMocks(); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("owns busy from probe start, rejects a duplicate and writes only the checked revision", async () => {
    const f = fixture();
    const op = start(f);
    expect(f.result.current.busy).toBe("source");
    expect(f.writes).toHaveLength(0);
    await act(async () => { await f.result.current.checkSource("source"); });
    expect(f.fetchMock).toHaveBeenCalledTimes(1);
    expect(await settle(op)).toMatchObject({ status: "healthy" });
    expect(f.writes).toHaveLength(1);
    expect(f.writes[0].predicates).toEqual({ id: "source", user_id: "owner-a", updated_at: initial.updated_at });
    expect(f.db()?.config).toMatchObject({ url: initial.config.url, detail: "keep", health: { status: "healthy" } });
    expect(f.result.current.busy).toBeNull();
  });

  it.each(["https://second.example/feed", ""])("a newer edit to %s supersedes a held check", async (url) => {
    const f = fixture();
    const op = start(f);
    await act(async () => { await f.result.current.updateSource("source", { name: "Renamed", kind: "rss", url }); });
    expect(await settle(op)).toBeNull();
    expect(f.writes).toHaveLength(1);
    expect(f.db()?.config).toEqual(url ? { url, detail: "keep" } : { detail: "keep" });
    expect(f.result.current.busy).toBeNull();
  });

  it("does not overwrite an unseen external config or metadata revision", async () => {
    const f = fixture();
    const op = start(f);
    const newer = { ...initial, name: "External", config: { url: "https://new.example", detail: "new" }, updated_at: "2026-12-02T00:00:00Z" };
    f.setDb(newer);
    expect(await settle(op)).toBeNull();
    expect(f.writes[0].predicates.updated_at).toBe(initial.updated_at);
    expect(f.db()).toEqual(newer);
    expect(f.result.current.busy).toBeNull();
  });

  it("drops the old result before writing when a local refresh sees a newer revision", async () => {
    const f = fixture();
    const old = start(f);
    const newer = { ...initial, config: { url: "https://new.example" }, updated_at: "2026-12-02T00:00:00Z" };
    f.setDb(newer);
    act(() => f.result.current.setSources([newer]));
    const next = start(f);
    expect(await settle(old)).toBeNull();
    expect(f.writes).toHaveLength(0);
    expect(f.result.current.busy).toBe("source");
    expect(await settle(next)).toMatchObject({ status: "healthy" });
    expect(f.fetchMock.mock.calls.map(([url]) => url)).toEqual([initial.config.url, newer.config.url]);
    expect(f.db()?.config.url).toBe(newer.config.url);
    expect(f.result.current.busy).toBeNull();
  });

  it("discards a deleted row before writing", async () => {
    const f = fixture();
    const op = start(f);
    f.setDb(null);
    act(() => f.result.current.setSources([]));
    expect(await settle(op)).toBeNull();
    expect(f.writes).toHaveLength(0);
    expect(f.result.current.sources).toEqual([]);
    expect(f.result.current.busy).toBeNull();
  });

  it("never resurrects an externally deleted row", async () => {
    const f = fixture();
    const op = start(f);
    f.setDb(null);
    expect(await settle(op)).toBeNull();
    expect(f.db()).toBeNull();
    expect(f.result.current.busy).toBeNull();
  });

  it("invalidates a held probe on an owner round trip without clearing a newer operation", async () => {
    const f = fixture();
    const old = start(f);
    f.rerender({ owner: "owner-b" });
    f.rerender({ owner: "owner-a" });
    const fresh = start(f);
    expect(await settle(old)).toBeNull();
    expect(f.result.current.busy).toBe("source");
    expect(f.writes).toHaveLength(0);
    expect(await settle(fresh)).toMatchObject({ status: "healthy" });
    expect(f.result.current.busy).toBeNull();
  });

  it("ignores a delayed write result after an owner switch", async () => {
    const f = fixture();
    const op = start(f);
    const write = held<void>();
    f.holdWrite(write.promise);
    await act(async () => { op.probe.resolve({ type: "opaque" } as Response); await Promise.resolve(); });
    expect(f.writes).toHaveLength(1);
    f.rerender({ owner: "owner-b" });
    const nextOwner = { ...initial, id: "source-b", user_id: "owner-b" };
    act(() => f.result.current.setSources([nextOwner]));
    await act(async () => { write.resolve(); await op.result; });
    expect(f.result.current.sources).toEqual([nextOwner]);
    expect(f.result.current.busy).toBeNull();
  });

  it("releases the row after failed fetch and after a normal retry", async () => {
    const f = fixture();
    f.fetchMock.mockRejectedValueOnce(new TypeError("offline")).mockResolvedValueOnce({ type: "opaque" });
    await act(async () => { expect(await f.result.current.checkSource("source")).toMatchObject({ status: "unavailable" }); });
    expect(f.result.current.busy).toBeNull();
    await act(async () => { expect(await f.result.current.checkSource("source")).toMatchObject({ status: "healthy" }); });
    expect(f.result.current.busy).toBeNull();
    expect(f.writes).toHaveLength(2);
  });

  it("does not start an address check for another owner's retained source list", async () => {
    const f = fixture();
    f.rerender({ owner: "owner-b" });
    await act(async () => { await f.result.current.checkSource("source"); });
    expect(f.fetchMock).not.toHaveBeenCalled();
    expect(f.writes).toHaveLength(0);
    expect(toast.error).not.toHaveBeenCalled();
  });
});

describe("shared Feed source busy ownership", () => {
  beforeEach(() => { vi.clearAllMocks(); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it.each([
    ["toggle", "check", false],
    ["toggle", "mutation", false],
    ["toggle", "check", true],
    ["remove", "mutation", true],
    ["remove", "check", false],
  ] as const)("keeps unrelated row ownership: %s, %s settles first, failure=%s", async (kind, first, fails) => {
    const other = { ...initial, id: "source-b", name: "Other Source" };
    let rows = [structuredClone(initial), other];
    const response = held<void>();
    const probe = held<Response>();
    const probeFetch = vi.fn().mockReturnValue(probe.promise);
    vi.stubGlobal("fetch", probeFetch);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    mockSupabaseClient.from.mockImplementation(() => {
      let patch: Partial<FeedSource> = {};
      let removing = false;
      let id = "";
      const q = {
        select() { return q; },
        order: async () => ({ data: rows, error: null }),
        eq(key: string, val: string) { if (key === "id") id = val; return q; },
        update(next: Partial<FeedSource>) { patch = next; return q; },
        delete() { removing = true; return q; },
        async single() {
          if (id === other.id) await response.promise;
          if (id === other.id && fails) return { data: null, error: { message: "fail" } };
          rows = rows.map(row => row.id === id ? { ...row, ...patch } : row);
          return { data: rows.find(row => row.id === id), error: null };
        },
        then(done: (value: { error: unknown }) => void) {
          void response.promise.then(() => {
            if (!fails && removing) rows = rows.filter(row => row.id !== id);
            done({ error: fails ? { message: "fail" } : null });
          });
        },
      };
      return q;
    });
    const f = renderHook(() => useFeedSources("owner-a"));
    await waitFor(() => expect(f.result.current.sources).toHaveLength(2));
    let check!: Promise<unknown>, mutation!: Promise<unknown>;
    act(() => { check = f.result.current.checkSource(initial.id); });
    expect(f.result.current.busyIds).toContain(initial.id);
    act(() => { mutation = kind === "toggle"
      ? f.result.current.setSourceEnabled(other.id, false)
      : f.result.current.removeSource(other.id); });
    expect(f.result.current.busyIds).toEqual(expect.arrayContaining([initial.id, other.id]));
    const completeCheck = () => act(async () => { probe.resolve({ type: "opaque" } as Response); await check; });
    const completeMutation = () => act(async () => { response.resolve(); await mutation; });
    const completeFirst = first === "check" ? completeCheck : completeMutation;
    const completeSecond = first === "check" ? completeMutation : completeCheck;
    await completeFirst();
    expect(f.result.current.busyIds).toEqual([first === "check" ? other.id : initial.id]);
    await completeSecond();
    expect(f.result.current.busyIds).toEqual([]);
    expect(f.result.current.sources.find(row => row.id === initial.id)?.config.health).toMatchObject({ status: "healthy" });
    expect(f.result.current.sources.find(row => row.id === other.id)?.enabled)
      .toBe(kind === "remove" && !fails ? undefined : fails);
    vi.restoreAllMocks();
  });
});
