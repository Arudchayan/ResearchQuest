import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useFeedFilters } from "../../hooks/useFeedFilters";
import { DEFAULT_FEED_FILTERS, forgetFeedSearch, saveFeedFilters } from "../../lib/feedFilters";

const save = (owner: string, q: string) =>
  saveFeedFilters(owner, { ...DEFAULT_FEED_FILTERS, q, type: "paper", status: "all" });

describe("useFeedFilters owner-bound debounce", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    localStorage.clear();
  });

  function setup(owner: string | undefined = "A") {
    const seen: Array<{ owner: string | undefined; q: string }> = [];
    const hook = renderHook(({ owner }: { owner: string | undefined }) => {
      const filters = useFeedFilters(owner);
      seen.push({ owner, q: filters.applied.q });
      return filters;
    }, { initialProps: { owner } });
    const change = (q: string) => act(() => hook.result.current.change({ q }));
    const advance = (ms = 250) => act(() => vi.advanceTimersByTime(ms));
    const switchTo = (owner: string | undefined) => hook.rerender({ owner });
    return { ...hook, seen, change, advance, switchTo };
  }

  it("debounces typing for 250ms and applies saved initial query immediately", () => {
    save("A", "saved");
    const f = setup();
    expect(f.result.current.applied.q).toBe("saved");
    f.change("typed");
    expect(f.result.current.pending).toBe(true);
    f.advance(249);
    expect(f.result.current.applied.q).toBe("saved");
    f.advance(1);
    expect(f.result.current.applied.q).toBe("typed");
    expect(f.result.current.pending).toBe(false);
  });

  it.each(["", "beta", "alpha"])("first B render uses B query %j, never A's pending text", q => {
    save("A", "alpha");
    save("B", q);
    const f = setup();
    f.change("private A");
    f.switchTo("B");
    expect(f.seen.filter(s => s.owner === "B").map(s => s.q)).toEqual(expect.arrayContaining([q]));
    expect(f.seen.filter(s => s.owner === "B").every(s => s.q === q)).toBe(true);
    expect(f.result.current.applied).toMatchObject({ q, type: "paper", status: "all" });
    f.advance();
    expect(f.result.current.applied.q).toBe(q);
    expect(f.result.current.pending).toBe(false);
  });

  it("clears at sign-out, reloads after forgetFeedSearch, never resurrects A text", () => {
    save("A", "alpha");
    const f = setup();
    f.change("private A");
    f.switchTo(undefined);
    expect(f.result.current.applied.q).toBe("");
    expect(f.seen.filter(s => !s.owner).every(s => s.q === "")).toBe(true);
    forgetFeedSearch("A");
    f.switchTo("A");
    expect(f.result.current.applied).toMatchObject({ q: "", type: "paper", status: "all" });
    f.advance();
    expect(f.result.current.applied.q).toBe("");
  });

  it("rapid A→B→A loads current saved A text, ignores retired timers", () => {
    save("A", "alpha"); save("B", "beta");
    const f = setup();
    f.change("A pending");
    f.advance(100);
    f.switchTo("B");
    f.change("B pending");
    f.advance(100);
    f.switchTo("A");
    expect(f.result.current.applied.q).toBe("A pending");
    f.advance(500);
    expect(f.result.current.applied.q).toBe("A pending");
  });

  it("reset clears immediately, cancels held typing and performs one storage operation", () => {
    save("A", "alpha");
    const f = setup();
    f.change("pending");
    const remove = vi.spyOn(localStorage, "removeItem");
    const set = vi.spyOn(localStorage, "setItem");
    remove.mockClear(); set.mockClear();
    act(() => f.result.current.reset());
    expect(f.result.current.applied).toEqual(DEFAULT_FEED_FILTERS);
    expect(f.result.current.pending).toBe(false);
    f.advance();
    expect(f.result.current.applied.q).toBe("");
    expect(remove).toHaveBeenCalledTimes(1);
    expect(set).not.toHaveBeenCalled();
  });

  it("non-search filter changes are immediate and do not restart the typing timer", () => {
    const f = setup();
    f.change("query");
    f.advance(200);
    act(() => f.result.current.change({ type: "news" }));
    expect(f.result.current.applied).toMatchObject({ type: "news", q: "" });
    f.advance(50);
    expect(f.result.current.applied).toMatchObject({ type: "news", q: "query" });
  });

  it("typing a new query cancels prior debounce and applies only the newest", () => {
    const f = setup();
    f.change("one"); f.advance(200);
    f.change("two"); f.advance(50);
    expect(f.result.current.applied.q).toBe("");
    f.advance(200);
    expect(f.result.current.applied.q).toBe("two");
  });
  it("starts with blank signed-out filters and never reads another owner's stored query", () => {
    save("A", "private");
    const f = renderHook(() => useFeedFilters(undefined));
    expect(f.result.current.applied).toEqual(DEFAULT_FEED_FILTERS);
    expect(f.result.current.pending).toBe(false);
  });

  it("does not write storage during owner changes or debounce settlement", () => {
    save("A", "alpha"); save("B", "beta");
    const f = setup();
    const set = vi.spyOn(localStorage, "setItem");
    const remove = vi.spyOn(localStorage, "removeItem");
    set.mockClear(); remove.mockClear();
    f.switchTo("B"); f.advance(); f.switchTo(undefined); f.advance();
    expect(set).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it("handles unreadable storage on owner transition without exposing earlier text", () => {
    save("A", "private");
    const f = setup();
    vi.spyOn(localStorage, "getItem").mockImplementationOnce(() => { throw new Error("denied"); });
    f.switchTo("B");
    expect(f.result.current.applied).toEqual(DEFAULT_FEED_FILTERS);
  });

  it("clearing the typed query preserves other filters", () => {
    save("A", "alpha");
    const f = setup();
    f.change("");
    f.advance(0);
    expect(f.result.current.applied).toMatchObject({ q: "", type: "paper", status: "all" });
  });

  it("same-owner rerender retains typing and does not restart timer", () => {
    const f = setup();
    f.change("alpha"); f.advance(200); f.switchTo("A"); f.advance(50);
    expect(f.result.current.applied.q).toBe("alpha");
  });

  it("same-query round-trip starts a new typing delay", () => {
    const f = setup();
    f.change("alpha"); f.advance(100); f.change("beta"); f.advance(100); f.change("alpha");
    f.advance(50);
    expect(f.result.current.applied.q).toBe("");
    f.advance(200);
    expect(f.result.current.applied.q).toBe("alpha");
  });

  it("reset from a settled query immediately clears first request filters", () => {
    save("A", "alpha");
    const f = setup();
    act(() => f.result.current.reset());
    expect(f.result.current.applied).toEqual(DEFAULT_FEED_FILTERS);
    expect(f.result.current.pending).toBe(false);
  });

});
