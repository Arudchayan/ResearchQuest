import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  bindFocusAccount,
  parkedFocusTimerKey,
} from "../../components/focus/focusUtils";
import {
  FOCUS_TIMER_STORAGE_KEY,
  initialFocusTimerData,
  useFocusTimerStore,
} from "../../store/focusTimerStore";

const T0 = 1_700_000_000_000;
const intention = { type: "freeform" as const, id: "freeform", title: "A's secret plan" };
const timer = () => useFocusTimerStore.getState();
const stored = () => localStorage.getItem(FOCUS_TIMER_STORAGE_KEY) ?? "";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
  bindFocusAccount(undefined);
  useFocusTimerStore.setState(initialFocusTimerData);
  localStorage.clear();
});
afterEach(() => vi.useRealTimers());

describe("Focus timer account binding (#997)", () => {
  it.each([
    ["switching straight to another account", ["b"]],
    ["signing out, then another account signing in", [undefined, "b"]],
  ])("hides a run after %s, and gives it back paused", (_name, steps) => {
    bindFocusAccount("a");
    timer().start({ selectedTarget: intention, sessionLength: 1500 });
    vi.setSystemTime(T0 + 60_000);
    steps.forEach((id) => bindFocusAccount(id));

    expect(timer()).toMatchObject({ status: "idle", selectedTarget: null, runId: null });
    expect(stored()).not.toContain("secret");

    vi.setSystemTime(T0 + 3_600_000);
    bindFocusAccount("a");
    expect(timer()).toMatchObject({ status: "paused", remainingSec: 1440, selectedTarget: intention });
    expect(localStorage.getItem(parkedFocusTimerKey("a"))).toBeNull();
  });

  it("keeps each account's run apart", () => {
    bindFocusAccount("a");
    timer().selectTarget(intention);
    bindFocusAccount("b");
    timer().selectTarget({ ...intention, title: "B's plan" });
    bindFocusAccount("a");
    expect(timer().selectedTarget?.title).toBe("A's secret plan");
    bindFocusAccount("b");
    expect(timer().selectedTarget?.title).toBe("B's plan");
  });

  it("leaves a live run alone when the same account is confirmed again, as after a reload", () => {
    bindFocusAccount("a");
    timer().start({ selectedTarget: intention, sessionLength: 1500 });
    const before = stored();
    bindFocusAccount("a");
    expect(timer().status).toBe("running");
    expect(stored()).toBe(before);
  });

  it("drops what a second tab still holds in memory once it hears of the switch", () => {
    bindFocusAccount("a");
    timer().selectTarget(intention);
    // The other tab already set A's record aside.
    localStorage.setItem(parkedFocusTimerKey("a"), stored());
    localStorage.removeItem(FOCUS_TIMER_STORAGE_KEY);
    bindFocusAccount("b");
    expect(timer().selectedTarget).toBeNull();
    expect(stored()).toBe("");
  });

  it("gives an unowned record from before this change to the signed-in account", () => {
    const legacy = JSON.stringify({ state: { status: "idle", selectedTarget: intention }, version: 0 });
    localStorage.setItem(FOCUS_TIMER_STORAGE_KEY, legacy);
    bindFocusAccount("a");
    expect(JSON.parse(stored()).state.ownerId).toBe("a");
    expect(timer().selectedTarget).toEqual(intention);
  });

  it("drops an unowned record when nobody is signed in", () => {
    localStorage.setItem(FOCUS_TIMER_STORAGE_KEY, JSON.stringify({ state: { selectedTarget: intention } }));
    bindFocusAccount(undefined);
    expect(stored()).toBe("");
  });
});
