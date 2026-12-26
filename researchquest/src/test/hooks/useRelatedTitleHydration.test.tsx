import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useRelatedItems } from "../../hooks/useRelatedItems";
import { useAppStore } from "../../store/appStore";
import { supabase } from "../../lib/supabase";

vi.mock("../../lib/supabase", () => ({ supabase: { from: vi.fn(), auth: { getUser: vi.fn() } } }));

type Read = { table: string; columns: string; filters: Record<string, string>; ids: string[] };
type Row = Record<string, unknown>;
type Reply = { data: Row[] | null; error: unknown };
const ok = (data: Row[]): Reply => ({ data, error: null });
const metadata = (id: string, title: string, owner = "a") => ({ id, title, user_id: owner, updated_at: "2026-12-01" });
function setup(answer: (read: Read) => Reply | Promise<Reply>) {
  const reads: Read[] = [];
  vi.mocked(supabase.from).mockImplementation(((table: string) => {
    const read: Read = { table, columns: "", filters: {}, ids: [] };
    const chain = {
      select(columns: string) { read.columns = columns; return chain; },
      eq(column: string, value: string) { read.filters[column] = value; return chain; },
      neq() { return chain; },
      in(_column: string, ids: string[]) { read.ids = ids; return chain; },
      then(resolve: (reply: Reply) => unknown, reject: (error: unknown) => unknown) {
        reads.push(read);
        return Promise.resolve(answer(read)).then(resolve, reject);
      },
    };
    return chain;
  }) as never);
  return reads;
}

describe("related records beyond the loaded library window", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({ notes: [], papers: [], ideas: [], topics: [] });
  });

  it("hydrates only missing titles, accepts only requested owner rows, and prefers newer cached data", async () => {
    useAppStore.setState({ papers: [metadata("cached", "Cached paper"), metadata("foreign", "Wrong account", "b")] as never });
    const reads = setup(read => {
      if (read.columns === "topic_id") return ok([{ topic_id: "t" }]);
      if (read.table === "topic_papers") return ok(["cached", "older", "foreign", "deleted"].map(paper_id => ({ paper_id, topic_id: "t" })));
      if (read.table === "topic_notes") return ok([{ note_id: "old-note", topic_id: "t" }]);
      if (read.table === "topic_ideas") return ok([{ idea_id: "old-idea", topic_id: "t" }]);
      if (read.table === "papers") return ok([metadata("older", "Older paper"), metadata("foreign", "Wrong owner", "b"), metadata("unrequested", "Unexpected")]);
      if (read.table === "notes") return ok([metadata("old-note", "")]);
      return ok([metadata("old-idea", "Older idea")]);
    });
    const { result } = renderHook(() => useRelatedItems("origin", "paper", "a"));
    await waitFor(() => expect(result.current.relatedItems).toHaveLength(4));
    expect(result.current.relatedItems.map(row => row.title).sort()).toEqual(["Cached paper", "Older idea", "Older paper", "Untitled note"]);
    expect(result.current.unavailableTypes).toEqual(["paper"]);
    const titles = reads.filter(read => !read.table.startsWith("topic_"));
    expect(titles).toHaveLength(3);
    for (const read of titles) {
      expect(read.filters).toEqual({ user_id: "a" });
      expect(read.columns).toBe("id,user_id,title,updated_at");
    }
    expect(titles.find(read => read.table === "papers")?.ids).toEqual(["older", "foreign", "deleted"]);
    const count = reads.length;
    act(() => useAppStore.setState({ papers: [metadata("cached", "Cached paper"), metadata("older", "Now loaded")] as never }));
    expect(result.current.relatedItems.map(row => row.title)).toContain("Now loaded");
    expect(result.current.relatedItems.map(row => row.title)).not.toContain("Older paper");
    expect(reads).toHaveLength(count);
  });

  it("bounds batches to 100 and retains good rows when one batch fails; retry recovers", async () => {
    let fail = true;
    const ids = Array.from({ length: 101 }, (_, i) => `paper-${i}`);
    const reads = setup(read => {
      if (read.columns === "topic_id") return ok([{ topic_id: "t" }]);
      if (read.table === "topic_papers") return ok(ids.map(paper_id => ({ paper_id, topic_id: "t" })));
      if (read.table.startsWith("topic_")) return ok([]);
      if (read.ids.length === 1 && fail) return { data: null, error: "offline" };
      return ok(read.ids.map(id => metadata(id, id)));
    });
    const { result } = renderHook(() => useRelatedItems("origin", "note", "a"));
    await waitFor(() => expect(result.current.relatedItems).toHaveLength(100));
    expect(result.current.unavailableTypes).toEqual(["paper"]);
    expect(reads.filter(read => read.table === "papers").map(read => read.ids.length)).toEqual([100, 1]);
    fail = false;
    act(() => { void result.current.refresh(); });
    await waitFor(() => expect(result.current.relatedItems).toHaveLength(101));
    expect(result.current.unavailableTypes).toEqual([]);
  });

  it("publishes cached links before a held batch and retains usable titles during retry", async () => {
    useAppStore.setState({ notes: [metadata("cached", "Cached note")] as never });
    let release!: (reply: Reply) => void;
    let pending = new Promise<Reply>(resolve => { release = resolve; });
    const reads = setup(read => {
      if (read.columns === "topic_id") return ok([{ topic_id: "t" }]);
      if (read.table === "topic_notes") return ok([{ note_id: "cached", topic_id: "t" }]);
      if (read.table === "topic_papers") return ok(["loaded", "held"].map(paper_id => ({ paper_id, topic_id: "t" })));
      if (read.table.startsWith("topic_")) return ok([]);
      return pending;
    });
    const { result } = renderHook(() => useRelatedItems("origin", "idea", "a"));
    await waitFor(() => expect(reads.some(read => read.table === "papers")).toBe(true));
    expect(result.current.loading).toBe(true);
    expect(result.current.relatedItems.map(row => row.title)).toEqual(["Cached note"]);

    await act(async () => release(ok([metadata("loaded", "Loaded paper")])));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.unavailableTypes).toEqual(["paper"]);
    expect(result.current.relatedItems.map(row => row.title)).toEqual(["Cached note", "Loaded paper"]);

    pending = new Promise<Reply>(resolve => { release = resolve; });
    act(() => { void result.current.refresh(); });
    await waitFor(() => expect(reads.filter(read => read.table === "papers")).toHaveLength(2));
    expect(result.current.loading).toBe(true);
    expect(result.current.relatedItems.map(row => row.title)).toEqual(["Cached note", "Loaded paper"]);
    expect(result.current.unavailableTypes).toEqual(["paper"]);
    await act(async () => release(ok([metadata("loaded", "Loaded paper"), metadata("held", "Recovered paper")])));
    expect(result.current.loading).toBe(false);
    expect(result.current.relatedItems.map(row => row.title)).toEqual(["Cached note", "Loaded paper", "Recovered paper"]);
    expect(result.current.unavailableTypes).toEqual([]);
  });

  it("discards delayed metadata across an owner switch and disable", async () => {
    let release!: (reply: Reply) => void;
    const pending = new Promise<Reply>(resolve => { release = resolve; });
    const reads = setup(read => {
      if (read.columns === "topic_id") return ok([{ topic_id: "t" }]);
      if (read.table === "topic_papers") return ok([{ paper_id: "older", topic_id: "t" }]);
      if (read.table.startsWith("topic_")) return ok([]);
      return read.filters.user_id === "a" ? pending : ok([metadata("older", "Owner B", "b")]);
    });
    const { result, rerender } = renderHook(({ owner, enabled }) => useRelatedItems("origin", "note", owner, { enabled }),
      { initialProps: { owner: "a", enabled: true } });
    await waitFor(() => expect(reads.some(read => read.table === "papers")).toBe(true));
    rerender({ owner: "b", enabled: true });
    await waitFor(() => expect(result.current.relatedItems.map(row => row.title)).toEqual(["Owner B"]));
    await act(async () => release(ok([metadata("older", "Private A")])));
    expect(result.current.relatedItems.map(row => row.title)).toEqual(["Owner B"]);
    rerender({ owner: "b", enabled: false });
    expect(result.current.relatedItems).toEqual([]);
  });
});
