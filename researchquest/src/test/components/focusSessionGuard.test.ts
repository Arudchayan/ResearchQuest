import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  currentFocusHydrateEpoch,
  ensureFocusSessionGuardAttached,
  subscribeFocusHydrateEpoch,
} from "../../components/focus/focusSessionGuard";
import {
  FOCUS_SESSION_STORAGE_KEY,
  FOCUS_TIMER_STORAGE_KEY,
} from "../../components/focus/focusUtils";

describe("focus session document lifecycle", () => {
  const navigation = new EventTarget();
  const timer = (status: "running" | "paused") => JSON.stringify({
    state: {
      status, sessionLength: 1500, remainingSec: 900, runId: "fixture-run",
      selectedTarget: { type: "note", id: "note-1" },
      deadlineMs: status === "running" ? 42 : null,
    },
  });

  beforeEach(() => {
    window.localStorage.clear();
    Object.defineProperty(window, "navigation", { configurable: true, value: navigation });
    ensureFocusSessionGuardAttached();
  });

  it.each(["pagehide", "pageswap", "beforeunload"] as const)(
    "%s notifies views but does not rewrite a running timer",
    (event) => {
      const storage = timer("running");
      window.localStorage.setItem(FOCUS_TIMER_STORAGE_KEY, storage);
      const listener = vi.fn();
      const unsubscribe = subscribeFocusHydrateEpoch(listener);
      try {
        window.dispatchEvent(new Event(event));
        expect(listener).toHaveBeenCalledTimes(1);
        expect(window.localStorage.getItem(FOCUS_TIMER_STORAGE_KEY)).toBe(storage);
        expect(window.localStorage.getItem(FOCUS_SESSION_STORAGE_KEY)).toBeNull();
      } finally {
        unsubscribe();
      }
    },
  );

  it("pageshow remounts a restored timer or BFCache page, not a fresh empty one", () => {
    const before = currentFocusHydrateEpoch();
    window.dispatchEvent(new Event("pageshow"));
    expect(currentFocusHydrateEpoch()).toBe(before);
    window.localStorage.setItem(FOCUS_TIMER_STORAGE_KEY, timer("paused"));
    window.dispatchEvent(new Event("pageshow"));
    expect(currentFocusHydrateEpoch()).toBe(before + 1);
    window.localStorage.clear();
    window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
    expect(currentFocusHydrateEpoch()).toBe(before + 2);
  });

  it("visibility changes leave the persisted deadline and mounted view alone", () => {
    const before = currentFocusHydrateEpoch();
    const storage = timer("running");
    window.localStorage.setItem(FOCUS_TIMER_STORAGE_KEY, storage);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(currentFocusHydrateEpoch()).toBe(before);
    expect(window.localStorage.getItem(FOCUS_TIMER_STORAGE_KEY)).toBe(storage);
    expect(window.localStorage.getItem(FOCUS_SESSION_STORAGE_KEY)).toBeNull();
  });

  it("remounts on same-path replace but not normal soft navigation", () => {
    const before = currentFocusHydrateEpoch();
    const event = (navigationType: string, url: string) => Object.assign(new Event("navigate"), {
      navigationType, destination: { url },
    });
    navigation.dispatchEvent(event("push", "/tasks"));
    navigation.dispatchEvent(event("replace", "/different"));
    expect(currentFocusHydrateEpoch()).toBe(before);
    navigation.dispatchEvent(event("replace", window.location.href));
    expect(currentFocusHydrateEpoch()).toBe(before + 1);
  });

  it("keeps the view mounted when history state is replaced in the same document", () => {
    const before = currentFocusHydrateEpoch();
    navigation.dispatchEvent(Object.assign(new Event("navigate"), {
      navigationType: "replace",
      destination: { url: window.location.href, sameDocument: true },
    }));
    expect(currentFocusHydrateEpoch()).toBe(before);
    navigation.dispatchEvent(Object.assign(new Event("navigate"), {
      navigationType: "replace",
      destination: { url: window.location.href, sameDocument: false },
    }));
    expect(currentFocusHydrateEpoch()).toBe(before + 1);
  });
});
