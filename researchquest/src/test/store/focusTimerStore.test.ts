import { persistPausedFocusSession, saveFocusSession } from "../components/focusLegacyFixtures";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  FOCUS_SESSION_STORAGE_KEY,
  loadStoredFocusSession,
  remainingSecondsOnRestore,
  restoredSessionNeedsContinue,
  type FocusSessionSnapshot,
} from "../../components/focus/focusUtils";
import {
  FOCUS_TIMER_STORAGE_KEY,
  initialFocusTimerData,
  useFocusTimerStore,
} from "../../store/focusTimerStore";

const SESSION_LENGTH = 25 * 60; // 1500s
const T0 = 1_700_000_000_000;

const liveSnapshot = (
  overrides: Partial<FocusSessionSnapshot> = {},
): FocusSessionSnapshot => ({
  version: 1,
  selectedTarget: { type: "note", id: "note-1" },
  sessionLength: SESSION_LENGTH,
  isRunning: false,
  startedAt: T0,
  timeLeft: SESSION_LENGTH,
  hasCompletedSession: false,
  sessionCount: 1,
  ...overrides,
});

describe("Focus run completion", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    useFocusTimerStore.setState(initialFocusTimerData);
    useFocusTimerStore.getState().start({
      selectedTarget: { type: "note", id: "note-1" },
      sessionLength: SESSION_LENGTH,
    });
  });

  afterEach(() => vi.useRealTimers());

  it("publishes and persists completion with its claim in a single transition", async () => {
    const running = useFocusTimerStore.getState();
    expect(running.completeRun()).toBeNull();
    expect(useFocusTimerStore.getState()).toBe(running);

    vi.setSystemTime(T0 + SESSION_LENGTH * 1000);
    const listener = vi.fn((state) => {
      expect(state.completeRun()).toBeNull();
    });
    const unsubscribe = useFocusTimerStore.subscribe(listener);
    expect(running.completeRun()).toBe(running);
    unsubscribe();

    const completion = {
      status: "complete",
      remainingSec: 0,
      deadlineMs: null,
      endsAt: null,
      awardedRunId: running.runId,
    };
    expect(listener).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining(completion),
      running,
    );
    const saved = window.localStorage.getItem(FOCUS_TIMER_STORAGE_KEY)!;
    expect(JSON.parse(saved).state).toMatchObject(completion);

    useFocusTimerStore.setState(initialFocusTimerData);
    window.localStorage.setItem(FOCUS_TIMER_STORAGE_KEY, saved);
    await useFocusTimerStore.persist.rehydrate();
    expect(useFocusTimerStore.getState()).toMatchObject(completion);
    expect(useFocusTimerStore.getState().completeRun()).toBeNull();
  });

  it("finishes a restored running snapshot whose award was already claimed", () => {
    const { runId, completeRun } = useFocusTimerStore.getState();
    useFocusTimerStore.setState({ awardedRunId: runId });
    vi.setSystemTime(T0 + SESSION_LENGTH * 1000);

    expect(completeRun()).toBeNull();
    expect(useFocusTimerStore.getState().status).toBe("complete");
  });
});

describe("focus timer persisted store shape", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("persists an active session that survives rehydration with its deadline material", () => {
    persistPausedFocusSession({
      selectedTarget: { type: "note", id: "note-1" },
      sessionLength: SESSION_LENGTH,
      liveIsRunning: true,
      liveStartedAt: T0,
      timeLeft: 24 * 60,
      hasCompletedSession: false,
      sessionCount: 1,
      keepAlive: true,
    });

    const raw = window.localStorage.getItem(FOCUS_SESSION_STORAGE_KEY);
    expect(raw).not.toBeNull();
    const rehydrated = loadStoredFocusSession();
    expect(rehydrated).not.toBeNull();
    expect(rehydrated?.selectedTarget).toEqual({
      type: "note",
      id: "note-1",
    });
    expect(rehydrated?.sessionLength).toBe(SESSION_LENGTH);
    expect(rehydrated?.timeLeft).toBe(24 * 60);
    expect(rehydrated?.sessionCount).toBe(1);
    // Deadline material must survive: a correct fix reconstructs the deadline
    // from storage, so startedAt must never be dropped for a live session.
    expect(rehydrated?.startedAt).toBe(T0);
  });

  it("restore is deadline-based: remaining reflects wall-clock elapsed since start", () => {
    // Started at T0 with a full 25:00 session; 3 minutes of wall-clock pass
    // while unmounted/hidden. Deadline-based remaining is 22:00, NOT the
    // last-painted 25:00 and NOT a reset to the full session length.
    const snapshot = liveSnapshot({ timeLeft: SESSION_LENGTH });
    const remaining = remainingSecondsOnRestore(snapshot, T0 + 3 * 60 * 1000);
    expect(remaining).toBe(22 * 60);
  });

  it("restore counts down partial progress against the deadline, not the frozen paint", () => {
    // 1 minute ticked live (last paint 24:00), then 2 minutes away.
    // Deadline-based: 25:00 - 3:00 = 22:00.
    const snapshot = liveSnapshot({ timeLeft: 24 * 60 });
    const remaining = remainingSecondsOnRestore(snapshot, T0 + 3 * 60 * 1000);
    expect(remaining).toBe(22 * 60);
  });

  it("a session whose deadline passed while away restores as expired (remaining 0)", () => {
    const snapshot = liveSnapshot({ timeLeft: 20 * 60 });
    expect(
      remainingSecondsOnRestore(snapshot, T0 + 30 * 60 * 1000),
    ).toBe(0);
  });

  it("a completed session never needs continue and never re-completes on rehydrate", () => {
    saveFocusSession(
      liveSnapshot({
        timeLeft: 0,
        startedAt: null,
        hasCompletedSession: true,
      }),
    );
    const rehydrated = loadStoredFocusSession();
    expect(rehydrated?.hasCompletedSession).toBe(true);
    expect(restoredSessionNeedsContinue(rehydrated)).toBe(false);
    expect(remainingSecondsOnRestore(rehydrated!, T0 + 60 * 60 * 1000)).toBe(0);

    // Re-saving the completed state (what a remount does) must be idempotent:
    // no new session material, no revived deadline.
    persistPausedFocusSession({
      selectedTarget: rehydrated!.selectedTarget,
      sessionLength: rehydrated!.sessionLength,
      liveIsRunning: false,
      liveStartedAt: null,
      timeLeft: 0,
      hasCompletedSession: true,
      sessionCount: rehydrated!.sessionCount ?? 0,
      keepAlive: false,
    });
    const again = loadStoredFocusSession();
    expect(again?.hasCompletedSession).toBe(true);
    expect(restoredSessionNeedsContinue(again)).toBe(false);
  });

  it("uses a dedicated persisted timer store when the fix introduces one", async () => {
    // Glob keeps this spec extension-agnostic; the store is in-tree, so assert
    // a hit instead of skipping the contract on an empty glob.
    const candidates = import.meta.glob("../../store/focusTimerStore.*");
    const keys = Object.keys(candidates);
    expect(keys).not.toHaveLength(0);

    const mod = (await (
      candidates[keys[0]] as () => Promise<Record<string, unknown>>
    )()) as Record<string, unknown>;
    const storeApi = mod.useFocusTimerStore as
      | { getState: () => Record<string, unknown> }
      | undefined;
    expect(storeApi, "useFocusTimerStore must be exported").toBeDefined();
    const state = storeApi!.getState();
    // Minimal contract: remaining-time readout + completion guard exist.
    expect(
      "remainingSeconds" in state ||
        "timeLeft" in state ||
        "endsAt" in state,
      "timer store must expose remaining-time state",
    ).toBe(true);
    expect(
      "hasCompleted" in state ||
        "completed" in state ||
        "status" in state,
      "timer store must expose completion state",
    ).toBe(true);
  });
});
