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

  it.each([false, true])("cross-row confirmed starting point transfer survives rejected role (%s queued)", async queued => {
    const { result } = await fixture();
    io.clear.mockResolvedValue(["a"]);
    let a!: Promise<boolean>, b!: Promise<boolean>, another!: Promise<boolean>;
    act(() => { a = result.current.setLink("a", { role: "supporting_evidence" }); });
    if (queued) act(() => { another = result.current.setLink("a", { role: null }); });
    act(() => { b = result.current.setLink("b", { role: "starting_point" }); });
    expect(await settle(1, true, b)).toBe(true);
    expect(await settle(0, false, a)).toBe(false);
    if (queued) expect(await settle(2, false, another)).toBe(false);
    expect(result.current.state.papers.meta.b?.role).toBe("starting_point");
    expect(result.current.state.papers.meta.a?.memo).toBe("Old A");
    expect(result.current.state.papers.meta.a?.role).toBeUndefined();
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

  it.each([
    [false, false, "starting_point"],
    [true, false, "supporting_evidence"],
    [false, true, undefined],
    [true, true, undefined],
  ] as const)("serializes rapid same-row Role writes (%s then %s)", async (firstOk, secondOk, expected) => {
    const { result } = await fixture();
    let first!: Promise<boolean>, second!: Promise<boolean>, memo!: Promise<boolean>;
    act(() => { first = result.current.setLink("a", { role: "supporting_evidence" }); });
    act(() => { second = result.current.setLink("a", { role: null }); });
    // Latest intent is visible immediately, but the second same-field network
    // request cannot settle before the first. Other fields remain independent.
    expect(result.current.state.papers.meta.a?.role).toBeUndefined();
    expect(io.write).toHaveBeenCalledTimes(1);
    act(() => { memo = result.current.setLink("a", { memo: "Independent memo" }); });
    expect(io.write).toHaveBeenCalledTimes(2);
    expect(await settle(1, true, memo)).toBe(true);
    expect(await settle(0, firstOk, first)).toBe(firstOk);
    expect(io.write).toHaveBeenCalledTimes(3);
    expect(io.write).toHaveBeenLastCalledWith("papers", "topic-a", "a", "synthetic", { role: null });
    expect(result.current.state.papers.meta.a?.role).toBeUndefined();
    expect(await settle(2, secondOk, second)).toBe(secondOk);
    expect(result.current.state.papers.meta.a?.role).toBe(expected);
    expect(result.current.state.papers.meta.a?.memo).toBe("Independent memo");
    expect(result.current.state.papers.meta.b?.memo).toBe("Old B");
  });

  it("does not dispatch a queued write after a scope ABA", async () => {
    const hook = await fixture();
    let first!: Promise<boolean>, queued!: Promise<boolean>, current!: Promise<boolean>;
    act(() => { first = hook.result.current.setLink("a", { role: "supporting_evidence" }); });
    act(() => { queued = hook.result.current.setLink("a", { role: null }); });
    expect(io.write).toHaveBeenCalledTimes(1);
    hook.rerender({ topicId: "topic-b" });
    await waitFor(() => expect(hook.result.current.state.papers.status).toBe("ready"));
    hook.rerender({ topicId: "topic-a" });
    await waitFor(() => expect(hook.result.current.state.papers.status).toBe("ready"));
    act(() => { current = hook.result.current.setLink("a", { role: "supporting_evidence" }); });
    expect(io.write).toHaveBeenCalledTimes(2);
    await act(async () => {
      pending[0]!.reject(new Error("Retired failure"));
      expect(await first).toBe(false);
      expect(await queued).toBe(false);
    });
    expect(io.write).toHaveBeenCalledTimes(2);
    expect(hook.result.current.state.papers.meta.a?.role).toBe("supporting_evidence");
    expect(await settle(1, true, current)).toBe(true);
  });

  it("never issues a retained or queued A request under owner B", async () => {
    const hook = renderHook(({ userId }) => useTopicConnectedWork({ topicId: "topic-a", userId, counts }), {
      initialProps: { userId: "owner-a" },
    });
    await waitFor(() => expect(hook.result.current.state.papers.status).toBe("ready"));
    const retained = hook.result.current.setLink;
    let first!: Promise<boolean>, queued!: Promise<boolean>, next!: Promise<boolean>;
    act(() => { first = retained("a", { role: "supporting_evidence" }); });
    act(() => { queued = retained("a", { role: null }); });
    hook.rerender({ userId: "owner-b" });
    await waitFor(() => expect(hook.result.current.state.papers.status).toBe("ready"));
    expect(await retained("a", { role: null })).toBe(false);
    act(() => { next = hook.result.current.setLink("a", { role: "competing_evidence" }); });
    expect(io.write.mock.calls.map((call) => call[3])).toEqual(["owner-a", "owner-b"]);
    await act(async () => {
      pending[0]!.resolve();
      expect(await first).toBe(true);
      expect(await queued).toBe(false);
    });
    expect(io.write.mock.calls.map((call) => call[3])).toEqual(["owner-a", "owner-b"]);
    expect(hook.result.current.state.papers.meta.a?.role).toBe("competing_evidence");
    expect(await settle(1, true, next)).toBe(true);
  });

  it("does not dispatch a queued write after its row was unlinked", async () => {
    const { result } = await fixture();
    let first!: Promise<boolean>, queued!: Promise<boolean>;
    act(() => { first = result.current.setLink("a", { role: "supporting_evidence" }); });
    act(() => { queued = result.current.setLink("a", { role: null }); });
    act(() => result.current.removeItem("papers", "a"));
    await act(async () => {
      pending[0]!.reject(new Error("Unlinked"));
      expect(await first).toBe(false);
      expect(await queued).toBe(false);
    });
    expect(io.write).toHaveBeenCalledTimes(1);
    expect(result.current.state.papers.meta.a).toBeUndefined();
  });

  it("never dispatches a queued role against a reattached link with the same paper id", async () => {
    const { result } = await fixture();
    let first!: Promise<boolean>, oldQueued!: Promise<boolean>;
    act(() => { first = result.current.setLink("a", { role: "supporting_evidence" }); });
    act(() => { oldQueued = result.current.setLink("a", { role: null }); });
    act(() => result.current.removeItem("papers", "a"));
    await act(async () => result.current.reload("papers", { quiet: true }));
    expect(result.current.state.papers.items.some((item) => item.id === "a")).toBe(true);
    expect(await settle(0, false, first)).toBe(false);
    expect(io.write).toHaveBeenCalledTimes(1);
    expect(await oldQueued).toBe(false);
    expect(result.current.state.papers.meta.a?.role).toBe("starting_point");
  });

  it("allows Undo restoration before reload without inheriting the retired lane", async () => {
    const { result } = await fixture();
    let first!: Promise<boolean>, oldQueued!: Promise<boolean>, undo!: Promise<boolean>;
    act(() => { first = result.current.setLink("a", { role: "supporting_evidence" }); });
    act(() => { oldQueued = result.current.setLink("a", { role: null }); });
    act(() => result.current.removeItem("papers", "a"));
    // TopicDetailView Undo reattaches then restores metadata before reload.
    act(() => { undo = result.current.setLink("a", { role: "starting_point", memo: "Original restored" }); });
    expect(io.write).toHaveBeenCalledTimes(2);
    expect(io.write).toHaveBeenLastCalledWith("papers", "topic-a", "a", "synthetic", {
      role: "starting_point", memo: "Original restored",
    });
    expect(await settle(1, true, undo)).toBe(true);
    await act(async () => {
      pending[0]!.reject(new Error("Retired failure"));
      expect(await first).toBe(false);
      expect(await oldQueued).toBe(false);
    });
    expect(io.write).toHaveBeenCalledTimes(2);
    expect(result.current.state.papers.meta.a).toMatchObject({ role: "starting_point", memo: "Original restored" });
  });

  it("does not issue the follow-up starting-point clear for an unlinked lifetime", async () => {
    const { result } = await fixture();
    let old!: Promise<boolean>;
    act(() => { old = result.current.setLink("b", { role: "starting_point" }); });
    act(() => result.current.removeItem("papers", "b"));
    expect(await settle(0, true, old)).toBe(true);
    expect(io.clear).not.toHaveBeenCalled();
    expect(result.current.state.papers.meta.a?.role).toBe("starting_point");
    expect(result.current.state.papers.meta.b).toBeUndefined();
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
