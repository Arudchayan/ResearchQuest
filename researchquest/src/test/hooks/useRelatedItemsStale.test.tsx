import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";
import { useAppStore } from "../../store/appStore";
import { useRelatedItems } from "../../hooks/useRelatedItems";
import { supabase } from "../../lib/supabase";
import { notifyTopicLinksChanged } from "../../lib/topicLinkEvents";

vi.mock("../../lib/supabase", () => ({
  supabase: { from: vi.fn(), auth: { getUser: vi.fn() } },
}));

type Result = { data: unknown[]; error: null };

/** Chain whose awaited result is decided by the paper id passed to `.eq("paper_id", id)`. */
function installSupabase(resolvers: Record<string, Promise<Result>>) {
  (supabase.from as unknown as ReturnType<typeof vi.fn>).mockImplementation(
    (table: string) => {
      let paperId: string | null = null;
      const chain: Record<string, unknown> = {};
      chain.select = () => chain;
      chain.in = () => chain;
      chain.neq = () => chain;
      chain.eq = (column: string, value: string) => {
        if (column === "paper_id") paperId = value;
        return chain;
      };
      chain.then = (
        resolve: (v: Result) => unknown,
        reject: (e: unknown) => unknown,
      ) => {
        if (table === "topic_papers" && paperId) {
          return resolvers[paperId]!.then(resolve, reject);
        }
        if (table === "topic_papers") {
          return Promise.resolve({
            data: [{ paper_id: "other", topic_id: "t" }],
            error: null,
          }).then(resolve, reject);
        }
        return Promise.resolve({ data: [], error: null }).then(resolve, reject);
      };
      return chain;
    },
  );
}

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

const topicRows: Result = { data: [{ topic_id: "t" }], error: null };

describe("useRelatedItems stale results", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({
      notes: [],
      papers: [
        {
          id: "other",
          title: "Other paper", user_id: "user-1",
          updated_at: "2024-01-01",
        } as never,
      ],
      ideas: [],
    });
  });

  it("ignores a slow request for a previous record", async () => {
    const a = deferred<Result>();
    const b = deferred<Result>();
    installSupabase({ "paper-a": a.promise, "paper-b": b.promise });

    const { result, rerender } = renderHook(
      ({ id }) => useRelatedItems(id, "paper", "user-1"),
      { initialProps: { id: "paper-a" } },
    );
    await waitFor(() => expect(result.current.loading).toBe(true));

    rerender({ id: "paper-b" });
    expect(result.current.relatedItems).toEqual([]);
    expect(result.current.loading).toBe(true);

    await act(async () => b.resolve(topicRows));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.relatedItems.map((i) => i.id)).toEqual(["other"]);

    // Releasing A afterwards must not change B's state.
    await act(async () => a.resolve({ data: [], error: null }));
    expect(result.current.loading).toBe(false);
    expect(result.current.relatedItems.map((i) => i.id)).toEqual(["other"]);
  });

  it("keeps B loading when A completes first", async () => {
    const a = deferred<Result>();
    const b = deferred<Result>();
    installSupabase({ "paper-a": a.promise, "paper-b": b.promise });

    const { result, rerender } = renderHook(
      ({ id }) => useRelatedItems(id, "paper", "user-1"),
      { initialProps: { id: "paper-a" } },
    );
    rerender({ id: "paper-b" });

    await act(async () => a.resolve(topicRows));
    expect(result.current.loading).toBe(true);
    expect(result.current.relatedItems).toEqual([]);

    await act(async () => b.resolve(topicRows));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.relatedItems).toHaveLength(1);
  });

  it("ignores a pending response once disabled", async () => {
    const a = deferred<Result>();
    installSupabase({ "paper-a": a.promise });

    const { result, rerender } = renderHook(
      ({ enabled }) =>
        useRelatedItems("paper-a", "paper", "user-1", { enabled }),
      { initialProps: { enabled: true } },
    );
    await waitFor(() => expect(result.current.loading).toBe(true));
    rerender({ enabled: false });
    expect(result.current.loading).toBe(false);

    await act(async () => a.resolve(topicRows));
    expect(result.current.relatedItems).toEqual([]);
  });

  it("names shared topics in a stable order and re-reads them when topic links change", async () => {
    let peers = [
      { paper_id: "other", topic_id: "t-rep" },
      { paper_id: "other", topic_id: "t-met" },
    ];
    useAppStore.setState({
      topics: [
        { id: "t-rep", name: "Replication", user_id: "user-1" },
        { id: "t-met", name: "Methods", user_id: "user-1" },
      ] as never,
    });
    (supabase.from as unknown as ReturnType<typeof vi.fn>).mockImplementation((table: string) => {
      let own = false;
      const chain: Record<string, unknown> = {};
      chain.select = () => chain;
      chain.in = () => chain;
      chain.neq = () => chain;
      chain.eq = (column: string) => {
        if (column === "paper_id") own = true;
        return chain;
      };
      chain.then = (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
        Promise.resolve({
          data: table !== "topic_papers" ? [] : own ? [{ topic_id: "t-rep" }, { topic_id: "t-met" }] : peers,
          error: null,
        }).then(resolve, reject);
      return chain;
    });

    const { result } = renderHook(() => useRelatedItems("paper-a", "paper", "user-1"));
    await waitFor(() => expect(result.current.relatedItems).toHaveLength(1));
    expect(result.current.relatedItems[0]!.topics.map((t) => t.name)).toEqual(["Methods", "Replication"]);

    peers = [];
    act(() => notifyTopicLinksChanged());
    expect(result.current.loading).toBe(false);
    await waitFor(() => expect(result.current.relatedItems).toHaveLength(0));
  });
});

