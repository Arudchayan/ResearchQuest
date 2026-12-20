import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import "../mocks/supabase";
import { mockSupabaseClient } from "../mocks/supabase";
import { useFeedSources } from "../../hooks/useFeedSources";
import type { FeedSource } from "../../types/database";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const stored = (overrides: Partial<FeedSource> = {}): FeedSource => ({
  id: "source-1",
  user_id: "user-1",
  name: "Alpha feed",
  kind: "rss",
  config: { url: "https://alpha.example/feed.xml", note: "keep me" },
  enabled: true,
  created_at: "2026-12-01T00:00:00.000Z",
  updated_at: "2026-12-01T00:00:00.000Z",
  ...overrides,
});

function builder(rows: FeedSource[]) {
  const calls: Array<[string, ...unknown[]]> = [];
  let patch: Record<string, unknown> = {};
  const b: Record<string, unknown> = {};
  const record = (name: string, ...args: unknown[]) => {
    calls.push([name, ...args]);
    return b;
  };
  b.select = vi.fn((...args: unknown[]) => record("select", ...args));
  b.eq = vi.fn((...args: unknown[]) => record("eq", ...args));
  b.order = vi.fn(async () => ({ data: rows, error: null }));
  b.insert = vi.fn((...args: unknown[]) => record("insert", ...args));
  b.update = vi.fn((next: Record<string, unknown>) => {
    patch = next;
    return record("update", next);
  });
  b.single = vi.fn(async () => ({ data: { ...rows[0], ...patch }, error: null }));
  return Object.assign(b, { calls });
}

async function mountWith(rows: FeedSource[]) {
  const b = builder(rows);
  mockSupabaseClient.from.mockReturnValue(b);
  const hook = renderHook(() => useFeedSources("user-1"));
  await waitFor(() => expect(hook.result.current.loading).toBe(false));
  return { ...hook, b };
}

describe("useFeedSources editing and checks", () => {
  beforeEach(() => {
    mockSupabaseClient.from.mockReset();
    vi.mocked(toast.error).mockReset();
    vi.mocked(toast.success).mockReset();
  });

  it("renames and re-addresses the same record, keeping other config", async () => {
    const { result, b } = await mountWith([stored()]);
    await act(async () => {
      await result.current.updateSource("source-1", {
        name: "Alpha renamed",
        kind: "rss",
        url: "https://alpha.example/new.xml",
      });
    });
    expect(b.update).toHaveBeenCalledWith({
      name: "Alpha renamed",
      kind: "rss",
      config: { url: "https://alpha.example/new.xml", note: "keep me" },
    });
    expect(b.calls).toContainEqual(["eq", "id", "source-1"]);
    expect(b.insert).not.toHaveBeenCalled();
    expect(result.current.sources).toHaveLength(1);
    expect(result.current.sources[0]).toMatchObject({ id: "source-1", name: "Alpha renamed" });
  });

  it("drops a stale health check when the address changes and keeps it when not", async () => {
    const health = { status: "healthy", checked_at: "2026-12-01T09:00:00.000Z", detail: "ok" };
    const { result, b } = await mountWith([
      stored({ config: { url: "https://alpha.example/feed.xml", health } }),
    ]);
    await act(async () => {
      await result.current.updateSource("source-1", { name: "Alpha", kind: "rss", url: "https://alpha.example/feed.xml" });
    });
    expect(b.update).toHaveBeenLastCalledWith(
      expect.objectContaining({ config: { url: "https://alpha.example/feed.xml", health } }),
    );
    await act(async () => {
      await result.current.updateSource("source-1", { name: "Alpha", kind: "rss", url: "https://elsewhere.example/feed.xml" });
    });
    expect(b.update).toHaveBeenLastCalledWith(
      expect.objectContaining({ config: { url: "https://elsewhere.example/feed.xml" } }),
    );
  });

  it("rejects another source's name and an invalid URL without writing", async () => {
    const { result, b } = await mountWith([stored(), stored({ id: "source-2", name: "Beta feed" })]);
    let saved: unknown = "unset";
    await act(async () => {
      saved = await result.current.updateSource("source-1", { name: "beta feed", kind: "rss", url: "" });
    });
    expect(saved).toBeNull();
    await act(async () => {
      saved = await result.current.updateSource("source-1", { name: "Alpha", kind: "rss", url: "ftp://x" });
    });
    expect(saved).toBeNull();
    expect(b.update).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledTimes(2);
  });

  it("allows keeping the source's own name", async () => {
    const { result, b } = await mountWith([stored()]);
    await act(async () => {
      await result.current.updateSource("source-1", { name: "ALPHA FEED", kind: "rss", url: "https://alpha.example/feed.xml" });
    });
    expect(b.update).toHaveBeenCalledTimes(1);
  });

  it("stores each connection check on the existing record and never inserts", async () => {
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockResolvedValueOnce({ type: "opaque" });
    vi.stubGlobal("fetch", fetchMock);
    try {
      const { result, b } = await mountWith([stored()]);
      let first: unknown;
      let second: unknown;
      await act(async () => { first = await result.current.checkSource("source-1"); });
      await act(async () => { second = await result.current.checkSource("source-1"); });
      expect(first).toMatchObject({ status: "unavailable" });
      expect(second).toMatchObject({ status: "healthy" });
      expect(b.update).toHaveBeenCalledTimes(2);
      expect(b.update).toHaveBeenLastCalledWith({
        config: expect.objectContaining({ note: "keep me", health: expect.objectContaining({ status: "healthy" }) }),
      });
      expect(b.insert).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
