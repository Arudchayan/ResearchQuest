import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useTopicConnectedWork } from "../../hooks/useTopicConnectedWork";
import type { Paper } from "../../types/database";

const io = vi.hoisted(() => ({
  fetch: vi.fn(), write: vi.fn(), clear: vi.fn(),
}));
vi.mock("../../lib/topicConnectedWork", () => ({
  BULK_PAGE_SIZE: 100, CONNECTED_KINDS: ["notes", "papers", "ideas"],
  PAGE_SIZE: 50, PREVIEW_SIZE: 3,
  fetchLinkPage: io.fetch, updateTopicLink: io.write, clearOtherStartingPoints: io.clear,
  fetchStartingPaperId: vi.fn().mockResolvedValue(null),
  fetchTopicPaperReferences: vi.fn().mockResolvedValue({}),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), info: vi.fn() } }));

const paper = (id: string) => ({ id, title: id, user_id: "u" } as Paper);
const empty = { items: [], total: 0, meta: {}, extended: true };
const original = () => ({ a: { memo: "Old A", role: "starting_point" }, b: { memo: "Old B" } });
const pending: Array<{ resolve: () => void; reject: (error: Error) => void }> = [];
const counts = { notes: 0, papers: 2, ideas: 0 };

async function fixture() {
  const hook = renderHook(({ topicId }) => useTopicConnectedWork({ topicId, userId: "synthetic", counts }), {
    initialProps: { topicId: "topic-a" },
  });
  await waitFor(() => expect(hook.result.current.state.papers.status).toBe("ready"));
  return hook;
}
async function settle(index: number, ok: boolean, promise: Promise<boolean>) {
  let result: boolean | undefined;
  await act(async () => {
    if (ok) pending[index]!.resolve();
    else pending[index]!.reject(new Error("Synthetic failure"));
    result = await promise;
  });
  return result;
}

describe("Topic link field rollback", () => {
  beforeEach(() => {
    pending.length = 0;
    vi.resetAllMocks();
    io.fetch.mockImplementation((kind: string) => Promise.resolve(kind === "papers"
      ? { ...empty, items: [paper("a"), paper("b")], total: 2, meta: original() }
      : empty));
    io.write.mockImplementation(() => new Promise<void>((resolve, reject) => pending.push({ resolve, reject })));
    io.clear.mockResolvedValue([]);
  });

  it.each([true, false])("retains successful B when A fails (A settles first: %s)", async aFirst => {
    const { result } = await fixture();
    let a!: Promise<boolean>, b!: Promise<boolean>;
    act(() => { a = result.current.setLink("a", { memo: "New A" }); });
    act(() => { b = result.current.setLink("b", { memo: "New B" }); });
    if (aFirst) {
      await settle(0, false, a);
      await settle(1, true, b);
    } else {
      await settle(1, true, b);
      await settle(0, false, a);
    }
    expect(result.current.state.papers.meta.a?.memo).toBe("Old A");
    expect(result.current.state.papers.meta.b?.memo).toBe("New B");
  });

  it.each([true, false])("rolls back both failed rows without resurrecting optimism (A first: %s)", async aFirst => {
    const { result } = await fixture();
    let a!: Promise<boolean>, b!: Promise<boolean>;
    act(() => { a = result.current.setLink("a", { memo: "New A" }); });
    act(() => { b = result.current.setLink("b", { memo: "New B" }); });
    if (aFirst) {
      await settle(0, false, a);
      await settle(1, false, b);
    } else {
      await settle(1, false, b);
      await settle(0, false, a);
    }
    expect(result.current.state.papers.meta.a?.memo).toBe("Old A");
    expect(result.current.state.papers.meta.b?.memo).toBe("Old B");
  });

  it("merges two optimistic writes queued in the same render", async () => {
    const { result } = await fixture();
    let a!: Promise<boolean>, b!: Promise<boolean>;
    act(() => {
      a = result.current.setLink("a", { memo: "New A" });
      b = result.current.setLink("b", { memo: "New B" });
    });
    expect(result.current.state.papers.meta.a?.memo).toBe("New A");
    expect(result.current.state.papers.meta.b?.memo).toBe("New B");
    expect(await settle(0, true, a)).toBe(true);
    expect(await settle(1, true, b)).toBe(true);
  });

  it("does not roll back a concurrent role when a rationale fails", async () => {
    const { result } = await fixture();
    let memo!: Promise<boolean>, role!: Promise<boolean>;
    act(() => { memo = result.current.setLink("a", { memo: "New A" }); });
    act(() => { role = result.current.setLink("a", { role: "supporting_evidence" }); });
    expect(await settle(1, true, role)).toBe(true);
    expect(await settle(0, false, memo)).toBe(false);
    expect(result.current.state.papers.meta.a).toMatchObject({ memo: "Old A", role: "supporting_evidence" });
  });

  it("does not roll back a concurrent rationale when a role fails", async () => {
    const { result } = await fixture();
    let role!: Promise<boolean>, memo!: Promise<boolean>;
    act(() => { role = result.current.setLink("a", { role: null }); });
    act(() => { memo = result.current.setLink("a", { memo: "New A" }); });
    expect(await settle(1, true, memo)).toBe(true);
    expect(await settle(0, false, role)).toBe(false);
    expect(result.current.state.papers.meta.a).toMatchObject({ memo: "New A", role: "starting_point" });
  });

  it("does not revive a row removed while its write was pending", async () => {
    const { result } = await fixture();
    let a!: Promise<boolean>;
    act(() => { a = result.current.setLink("a", { memo: "New A" }); });
    act(() => result.current.removeItem("papers", "a"));
    await settle(0, false, a);
    expect(result.current.state.papers.meta.a).toBeUndefined();
  });

  it("does not revert newer fetched values on failure", async () => {
    const { result } = await fixture();
    let a!: Promise<boolean>;
    act(() => { a = result.current.setLink("a", { memo: "New A" }); });
    io.fetch.mockImplementation((kind: string) => Promise.resolve(kind === "papers"
      ? { ...empty, items: [paper("a"), paper("b")], total: 2, meta: { ...original(), a: { memo: "Fetched A" } } }
      : empty));
    await act(async () => result.current.reload("papers", { quiet: true }));
    await settle(0, false, a);
    expect(result.current.state.papers.meta.a?.memo).toBe("Fetched A");
  });

  it("ignores obsolete A settlement following A to B to A scope changes", async () => {
    const { result, rerender } = await fixture();
    let old!: Promise<boolean>, current!: Promise<boolean>;
    act(() => { old = result.current.setLink("a", { memo: "Same value" }); });
    rerender({ topicId: "topic-b" });
    await waitFor(() => expect(result.current.state.papers.status).toBe("ready"));
    rerender({ topicId: "topic-a" });
    await waitFor(() => expect(result.current.state.papers.status).toBe("ready"));
    act(() => { current = result.current.setLink("a", { memo: "Same value" }); });
    await settle(0, false, old);
    expect(result.current.state.papers.meta.a?.memo).toBe("Same value");
    await settle(1, true, current);
    expect(result.current.state.papers.meta.a?.memo).toBe("Same value");
  });

  it("clears earlier starting-point roles without restoring an old rationale map", async () => {
    const { result } = await fixture();
    io.clear.mockResolvedValue(["a"]);
    let role!: Promise<boolean>, memo!: Promise<boolean>;
    act(() => { role = result.current.setLink("b", { role: "starting_point" }); });
    act(() => { memo = result.current.setLink("a", { memo: "New A" }); });
    expect(await settle(1, true, memo)).toBe(true);
    expect(await settle(0, true, role)).toBe(true);
    expect(result.current.state.papers.meta.a?.role).toBeUndefined();
    expect(result.current.state.papers.meta.a?.memo).toBe("New A");
    expect(result.current.state.papers.meta.b?.role).toBe("starting_point");
  });
});
