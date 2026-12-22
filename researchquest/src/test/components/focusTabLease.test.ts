import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  FOCUS_LEASE_STORAGE_KEY,
  FOCUS_LEASE_TTL_MS,
  FOCUS_TAB_ID,
  claimFocusLease,
  isFocusLeaseHeldByOtherTab,
  releaseFocusLease,
} from "../../components/focus/focusTabLease";
import {
  FOCUS_TIMER_STORAGE_KEY,
  prepareFocusTimerStorageForNewDocument,
} from "../../components/focus/focusUtils";

const T0 = 1_700_000_000_000;

const runningRecord = () =>
  JSON.stringify({
    version: 0,
    state: {
      selectedTarget: { type: "note", id: "note-1" },
      sessionLength: 1500,
      status: "running",
      deadlineMs: T0 + 600_000,
      endsAt: T0 + 600_000,
      remainingSec: 1500,
      startedAtMs: T0 - 900_000,
      runId: "run-a",
      sessionCount: 1,
      awardedRunId: null,
    },
  });

const storedStatus = () =>
  JSON.parse(window.localStorage.getItem(FOCUS_TIMER_STORAGE_KEY) ?? "null")?.state.status;

describe("Focus tab lease", () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(() => window.localStorage.clear());

  it("treats only a fresh lease from another tab as foreign", () => {
    expect(isFocusLeaseHeldByOtherTab(T0)).toBe(false);

    claimFocusLease("run-a", T0, "other-tab");
    expect(isFocusLeaseHeldByOtherTab(T0 + 1_000)).toBe(true);
    expect(isFocusLeaseHeldByOtherTab(T0 + FOCUS_LEASE_TTL_MS)).toBe(false);

    claimFocusLease("run-a", T0, FOCUS_TAB_ID);
    expect(isFocusLeaseHeldByOtherTab(T0 + 1_000)).toBe(false);
  });

  it("only releases a lease this tab owns", () => {
    claimFocusLease("run-a", T0, "other-tab");
    releaseFocusLease();
    expect(window.localStorage.getItem(FOCUS_LEASE_STORAGE_KEY)).not.toBeNull();
    claimFocusLease("run-a", T0, FOCUS_TAB_ID);
    releaseFocusLease();
    expect(window.localStorage.getItem(FOCUS_LEASE_STORAGE_KEY)).toBeNull();
  });

  it("opening a new document does not pause a run another live tab owns", () => {
    window.localStorage.setItem(FOCUS_TIMER_STORAGE_KEY, runningRecord());
    claimFocusLease("run-a", T0 - 1_000, "other-tab");
    prepareFocusTimerStorageForNewDocument(T0);
    expect(storedStatus()).toBe("running");
  });

  it("still pauses a running record when no live tab owns it (reload or crash)", () => {
    window.localStorage.setItem(FOCUS_TIMER_STORAGE_KEY, runningRecord());
    prepareFocusTimerStorageForNewDocument(T0);
    expect(storedStatus()).toBe("paused");

    window.localStorage.setItem(FOCUS_TIMER_STORAGE_KEY, runningRecord());
    claimFocusLease("run-a", T0 - FOCUS_LEASE_TTL_MS - 1, "other-tab");
    prepareFocusTimerStorageForNewDocument(T0);
    expect(storedStatus()).toBe("paused");
  });

  it("does not leave a lease behind when the unloading document claims again", () => {
    claimFocusLease("run-a", T0);
    window.dispatchEvent(new Event("pagehide"));
    // Focus remounts during pagehide and its clock tries to claim again.
    claimFocusLease("run-a", T0);
    expect(window.localStorage.getItem(FOCUS_LEASE_STORAGE_KEY)).toBeNull();

    window.dispatchEvent(new Event("pageshow"));
    claimFocusLease("run-a", T0);
    expect(window.localStorage.getItem(FOCUS_LEASE_STORAGE_KEY)).not.toBeNull();
  });
});
