import { persistPausedFocusSession, saveFocusSession } from "./focusLegacyFixtures";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  FOCUS_SESSION_STORAGE_KEY,
  FOCUS_TIMER_STORAGE_KEY,
  legacyImportForStore,
  remainingSecondsOnRestore,
  restoredSessionNeedsContinue,
  prepareFocusTimerStorageForNewDocument,
  isFocusDocumentReload,
  type FocusSessionSnapshot,
} from "../../components/focus/focusUtils";

const runningSnapshot = (
  overrides: Partial<FocusSessionSnapshot> = {},
): FocusSessionSnapshot => ({
  version: 1,
  selectedTarget: { type: "note", id: "note-1" },
  sessionLength: 25 * 60,
  isRunning: true,
  startedAt: Date.now() - 2 * 60 * 1000,
  timeLeft: 24 * 60 + 4,
  hasCompletedSession: false,
  sessionCount: 1,
  ...overrides,
});

describe("focus session hydrate", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("derives remaining from the startedAt anchor when no deadline is stored", () => {
    const snapshot = runningSnapshot();
    expect(remainingSecondsOnRestore(snapshot)).toBe(23 * 60);
    expect(restoredSessionNeedsContinue(snapshot)).toBe(true);
  });

  it("still completes a session whose wall-clock remaining is already 0", () => {
    const snapshot = runningSnapshot({
      startedAt: Date.now() - 30 * 60 * 1000,
      timeLeft: 20 * 60,
    });
    expect(remainingSecondsOnRestore(snapshot)).toBe(0);
  });

  it("persist writes a live run through with isRunning true and its deadline", () => {
    const startedAt = Date.now() - 56 * 1000;
    const deadline = startedAt + 25 * 60 * 1000;
    persistPausedFocusSession({
      selectedTarget: { type: "note", id: "note-1" },
      sessionLength: 25 * 60,
      liveIsRunning: true,
      liveStartedAt: startedAt,
      deadline,
      timeLeft: 24 * 60 + 4,
      hasCompletedSession: false,
      sessionCount: 1,
      keepAlive: false,
    });
    const stored = JSON.parse(
      window.localStorage.getItem(FOCUS_SESSION_STORAGE_KEY)!,
    ) as FocusSessionSnapshot;
    expect(stored.isRunning).toBe(true);
    expect(stored.timeLeft).toBe(24 * 60 + 4);
    expect(stored.startedAt).toBe(startedAt);
    expect(stored.deadline).toBe(deadline);
  });

  it("persist writes last painted timeLeft, not wall-clock since a Continue startedAt", () => {
    persistPausedFocusSession({
      selectedTarget: { type: "note", id: "note-1" },
      sessionLength: 25 * 60,
      liveIsRunning: false,
      liveStartedAt: null,
      timeLeft: 24 * 60 + 41,
      hasCompletedSession: false,
      sessionCount: 1,
      keepAlive: true,
    });
    const stored = JSON.parse(
      window.localStorage.getItem(FOCUS_SESSION_STORAGE_KEY)!,
    ) as FocusSessionSnapshot;
    expect(stored.isRunning).toBe(false);
    expect(stored.timeLeft).toBe(24 * 60 + 41);
    expect(stored.deadline).toBeNull();
  });

  it("deadline snapshots restore deadline-derived remaining, not last painted", () => {
    const now = Date.now();
    const live = runningSnapshot({
      startedAt: now - 2 * 60 * 1000,
      deadline: now - 2 * 60 * 1000 + 25 * 60 * 1000,
      timeLeft: 25 * 60,
    });
    expect(remainingSecondsOnRestore(live, now)).toBe(23 * 60);
    expect(restoredSessionNeedsContinue(live)).toBe(true);

    const expired = runningSnapshot({
      startedAt: now - 30 * 60 * 1000,
      deadline: now - 30 * 60 * 1000 + 25 * 60 * 1000,
      timeLeft: 20 * 60,
    });
    expect(remainingSecondsOnRestore(expired, now)).toBe(0);
  });

  it("legacyImportForStore resumes anchored snapshots live and freezes anchorless ones paused", () => {
    const now = Date.now();
    const liveImport = legacyImportForStore(
      runningSnapshot({
        startedAt: now - 2 * 60 * 1000,
        deadline: now - 2 * 60 * 1000 + 25 * 60 * 1000,
        timeLeft: 25 * 60,
      }),
      now,
    );
    expect(liveImport?.status).toBe("running");
    expect(liveImport?.deadlineMs).toBe(now - 2 * 60 * 1000 + 25 * 60 * 1000);
    expect(liveImport?.remainingSec).toBe(23 * 60);
    expect(liveImport?.runId).not.toBeNull();

    // Pre-fix snapshot without a deadline but with a startedAt anchor resumes
    // live against the reconstructed deadline (startedAt + sessionLength).
    const legacyImport = legacyImportForStore(runningSnapshot(), now);
    expect(legacyImport?.status).toBe("running");
    expect(legacyImport?.remainingSec).toBe(23 * 60);
    expect(legacyImport?.runId).not.toBeNull();

    // Anchorless snapshot (explicit pause) restores as a paused Continue-hold.
    const pausedImport = legacyImportForStore(
      runningSnapshot({ isRunning: false, startedAt: null }),
      now,
    );
    expect(pausedImport?.status).toBe("paused");
    expect(pausedImport?.deadlineMs).toBeNull();
    expect(pausedImport?.remainingSec).toBe(24 * 60 + 4);

    expect(legacyImportForStore(null, now)).toBeNull();
  });

  it("saveFocusSession running crash snapshot restores deadline-derived", () => {
    const snapshot = runningSnapshot();
    saveFocusSession(snapshot);
    expect(restoredSessionNeedsContinue(snapshot)).toBe(true);
    expect(remainingSecondsOnRestore(snapshot)).toBe(23 * 60);
  });

  it("migrates a legacy run once, frozen at the last saved time", () => {
    prepareFocusTimerStorageForNewDocument();
    expect(window.localStorage.getItem(FOCUS_TIMER_STORAGE_KEY)).toBeNull();

    saveFocusSession(runningSnapshot({ timeLeft: 24 * 60 + 55 }));
    prepareFocusTimerStorageForNewDocument();
    const raw = window.localStorage.getItem(FOCUS_TIMER_STORAGE_KEY)!;
    expect(JSON.parse(raw).state).toMatchObject({
      status: "paused", remainingSec: 24 * 60 + 55, deadlineMs: null,
      selectedTarget: { type: "note", id: "note-1" },
    });
    expect(window.localStorage.getItem(FOCUS_SESSION_STORAGE_KEY)).toBeNull();

    saveFocusSession(runningSnapshot({ timeLeft: 100 }));
    prepareFocusTimerStorageForNewDocument();
    expect(window.localStorage.getItem(FOCUS_TIMER_STORAGE_KEY)).toBe(raw);
    expect(window.localStorage.getItem(FOCUS_SESSION_STORAGE_KEY)).toBeNull();
  });

  it("does not revive a stale legacy run when the current run was reset", () => {
    const current = JSON.stringify({ state: { status: "idle", runId: null, sessionLength: 1500, remainingSec: 1500, selectedTarget: null, deadlineMs: null }, version: 0 });
    window.localStorage.setItem(FOCUS_TIMER_STORAGE_KEY, current);
    saveFocusSession(runningSnapshot());
    prepareFocusTimerStorageForNewDocument();
    expect(window.localStorage.getItem(FOCUS_TIMER_STORAGE_KEY)).toBe(current);
    expect(window.localStorage.getItem(FOCUS_SESSION_STORAGE_KEY)).toBeNull();
  });

  it.each([
    { status: "paused" },
    { status: "running", sessionLength: 1500, remainingSec: 6,
      selectedTarget: { type: "note", id: "note-1" }, runId: "partial", deadlineMs: null },
  ])("recovers the legacy countdown if the current snapshot is incomplete", (partial) => {
    window.localStorage.setItem(FOCUS_TIMER_STORAGE_KEY, JSON.stringify({ state: partial, version: 0 }));
    saveFocusSession(runningSnapshot({ timeLeft: 431 }));
    prepareFocusTimerStorageForNewDocument();
    const { state } = JSON.parse(window.localStorage.getItem(FOCUS_TIMER_STORAGE_KEY)!);
    expect(state).toMatchObject({
      status: "paused", remainingSec: 431, selectedTarget: { type: "note", id: "note-1" },
    });
    expect(window.localStorage.getItem(FOCUS_SESSION_STORAGE_KEY)).toBeNull();
  });

  it("retains the legacy source if the current-format write fails", () => {
    saveFocusSession(runningSnapshot());
    const old = window.localStorage.getItem(FOCUS_SESSION_STORAGE_KEY);
    const spy = vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
      throw new Error("Storage full");
    });
    try {
      prepareFocusTimerStorageForNewDocument();
      expect(window.localStorage.getItem(FOCUS_SESSION_STORAGE_KEY)).toBe(old);
    } finally {
      spy.mockRestore();
    }
  });

  it("preserves a legacy completion and marks its award claimed", () => {
    saveFocusSession(runningSnapshot({ timeLeft: 0, hasCompletedSession: true }));
    prepareFocusTimerStorageForNewDocument();
    const { state } = JSON.parse(window.localStorage.getItem(FOCUS_TIMER_STORAGE_KEY)!);
    expect(state.status).toBe("complete");
    expect(state.remainingSec).toBe(0);
    expect(state.awardedRunId).toBe(state.runId);
    expect(window.localStorage.getItem(FOCUS_SESSION_STORAGE_KEY)).toBeNull();
  });

  it("boot rewrite pauses a live persist-store run at deadline remaining, empty persist stays empty", () => {
    expect(window.localStorage.getItem(FOCUS_TIMER_STORAGE_KEY)).toBeNull();
    prepareFocusTimerStorageForNewDocument();
    expect(window.localStorage.getItem(FOCUS_TIMER_STORAGE_KEY)).toBeNull();

    const now = Date.now();
    const remaining = 24 * 60 + 55;
    window.localStorage.setItem(
      FOCUS_TIMER_STORAGE_KEY,
      JSON.stringify({
        state: {
          selectedTarget: { type: "note", id: "note-1" },
          sessionLength: 25 * 60,
          status: "running",
          deadlineMs: now + remaining * 1000,
          endsAt: now + remaining * 1000,
          remainingSec: 25 * 60,
          startedAtMs: now - 5 * 1000,
          runId: "run-1",
          sessionCount: 1,
          awardedRunId: null,
        },
        version: 0,
      }),
    );
    prepareFocusTimerStorageForNewDocument();
    const parsed = JSON.parse(
      window.localStorage.getItem(FOCUS_TIMER_STORAGE_KEY)!,
    ) as {
      state: {
        status: string;
        deadlineMs: number | null;
        endsAt: number | null;
        remainingSec: number;
      };
    };
    expect(parsed.state.status).toBe("paused");
    expect(parsed.state.deadlineMs).toBeNull();
    expect(parsed.state.endsAt).toBeNull();
    expect(parsed.state.remainingSec).toBe(remaining);
  });

  it("empty / never-started snapshot stays Start-only and does not persist", () => {
    expect(restoredSessionNeedsContinue(null)).toBe(false);
    persistPausedFocusSession({
      selectedTarget: { type: "note", id: "note-1" },
      sessionLength: 25 * 60,
      liveIsRunning: false,
      liveStartedAt: null,
      timeLeft: 25 * 60,
      hasCompletedSession: false,
      sessionCount: 0,
      keepAlive: false,
    });
    expect(window.localStorage.getItem(FOCUS_SESSION_STORAGE_KEY)).toBeNull();
    expect(
      restoredSessionNeedsContinue({
        version: 1,
        selectedTarget: { type: "note", id: "note-1" },
        sessionLength: 25 * 60,
        isRunning: false,
        startedAt: null,
        timeLeft: 25 * 60,
        hasCompletedSession: false,
        sessionCount: 0,
      }),
    ).toBe(false);
  });

  it("isFocusDocumentReload is true only for navigation type=reload", () => {
    expect(isFocusDocumentReload()).toBe(false);

    const spy = vi
      .spyOn(performance, "getEntriesByType")
      .mockImplementation((type) => {
        if (type === "navigation") {
          return [{ type: "navigate" } as PerformanceNavigationTiming];
        }
        return [];
      });
    expect(isFocusDocumentReload()).toBe(false);

    spy.mockImplementation((type) => {
      if (type === "navigation") {
        return [{ type: "reload" } as PerformanceNavigationTiming];
      }
      return [];
    });
    expect(isFocusDocumentReload()).toBe(true);
    spy.mockRestore();
  });
});
