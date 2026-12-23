// Live Pomodoro/Focus countdown authority.
//
// The countdown is deadline-derived: `remaining = deadline - Date.now()`.
// The tick interval only re-renders; wall-clock time always counts, so the
// timer survives in-app navigation, unmount/remount, and hidden tabs.
// Hard reload (new document) is different: boot rewrite pauses the persisted
// snapshot so Focus remounts frozen with Continue, matching #805.
// Pause/resume shifts the deadline; completion fires when the deadline
// passes. Persisted to localStorage (same zustand/persist pattern as
// todayPlanStore/topicKindStore).
import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
  FOCUS_TIMER_STORAGE_KEY,
  currentFocusAccountId,
  onFocusAccountChange,
  type SelectedTarget,
} from "../components/focus/focusUtils";

export type FocusTimerStatus = "idle" | "running" | "paused" | "complete";

export { FOCUS_TIMER_STORAGE_KEY };

export const DEFAULT_FOCUS_SESSION_SECONDS = 25 * 60;
/** Shortest active time that "Finish early" will record. */
export const FOCUS_MIN_LOG_SECONDS = 60;

export interface FocusTimerData {
  /** Target + length frozen at start for the live run. */
  selectedTarget: SelectedTarget | null;
  sessionLength: number;
  /**
   * Length chosen for the next run while a run is live or just completed.
   * That run keeps its frozen `sessionLength` until Reset or a new start.
   */
  nextSessionLength: number | null;
  status: FocusTimerStatus;
  /** Wall-clock epoch ms the live run ends. Set while running. */
  deadlineMs: number | null;
  /**
   * Alias of `deadlineMs` kept for the persisted-store contract (remaining-time
   * readout): while running it is the epoch ms the run ends, else null.
   */
  endsAt: number | null;
  /** Display value while idle/paused/complete. */
  remainingSec: number;
  startedAtMs: number | null;
  /** When the paused run stopped counting; null if not paused or not known. */
  pausedAtMs: number | null;
  /** Stable id for the live run; completion XP is awarded once per run. */
  runId: string | null;
  sessionCount: number;
  /** Run whose completion effects have been claimed, including across restores. */
  awardedRunId: string | null;
  /** Active seconds of the completed run (pauses excluded), else null. */
  focusedSec: number | null;
  /**
   * XP the server credited for the completed run. "pending" while this document
   * waits for the answer; null when it is not known (failed, or reloaded).
   */
  runXp: number | "pending" | null;
  /** Device preference: keep the target title out of OS notifications. */
  hideNotificationTitle: boolean;
  /** Show whole minutes and the end time instead of a ticking countdown. */
  hideSeconds: boolean;
  /** Chosen minutes of Focus per day; null means no target. */
  dailyGoalMin: number | null;
  /** Target and planned length of the last completed run, to set up again. */
  lastRun: { target: SelectedTarget; sessionLength: number } | null;
}

export const initialFocusTimerData: FocusTimerData = {
  selectedTarget: null,
  sessionLength: DEFAULT_FOCUS_SESSION_SECONDS,
  nextSessionLength: null,
  status: "idle",
  deadlineMs: null,
  endsAt: null,
  remainingSec: DEFAULT_FOCUS_SESSION_SECONDS,
  startedAtMs: null,
  pausedAtMs: null,
  runId: null,
  sessionCount: 0,
  awardedRunId: null,
  focusedSec: null,
  runXp: null,
  hideNotificationTitle: false,
  lastRun: null,
  hideSeconds: false,
  dailyGoalMin: null,
};

/** Deadline-derived remaining. Pure + unit-testable. */
export function remainingSecondsForRun(
  snapshot: Pick<FocusTimerData, "status" | "deadlineMs" | "remainingSec">,
  nowMs = Date.now(),
): number {
  if (
    snapshot.status === "running" &&
    typeof snapshot.deadlineMs === "number"
  ) {
    return Math.max(0, Math.ceil((snapshot.deadlineMs - nowMs) / 1000));
  }
  return Math.max(0, Math.floor(snapshot.remainingSec));
}

export function makeFocusRunId(nowMs = Date.now()): string {
  return `${nowMs.toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

interface FocusTimerActions {
  /** Fresh start: new run id, new deadline, session count + 1. */
  start: (input: {
    selectedTarget: SelectedTarget;
    sessionLength: number;
    nowMs?: number;
  }) => void;
  /** Freeze the countdown: capture deadline-derived remaining, drop deadline. */
  pause: (nowMs?: number) => void;
  /** Shift the deadline forward by the paused remaining. */
  resume: (nowMs?: number) => void;
  /** Back to idle (keeps target/length for the next start). */
  resetRun: () => void;
  /** Pick (or re-pick) a target: stops any live run, arms an idle session. */
  selectTarget: (target: SelectedTarget | null) => void;
  /** Set the idle session length; a live or completed run keeps its frozen length and queues the choice. */
  setSessionLength: (sessionLength: number) => void;
  /**
   * Finish an expired run, or with `early` a live one with enough active time,
   * and return its snapshot only to the first caller.
   */
  completeRun: (early?: boolean) => FocusTimerData | null;
  /** Record the award outcome, only on the completed run it belongs to. */
  setRunXp: (runId: string | null, runXp: FocusTimerData["runXp"]) => void;
}

export const useFocusTimerStore = create<FocusTimerData & FocusTimerActions>()(
  persist(
    (set, get) => ({
      ...initialFocusTimerData,
      start: ({ selectedTarget, sessionLength, nowMs = Date.now() }) => {
        const runId = makeFocusRunId(nowMs);
        const deadlineMs = nowMs + sessionLength * 1000;
        set({
          selectedTarget,
          sessionLength,
          nextSessionLength: null,
          status: "running",
          startedAtMs: nowMs,
          pausedAtMs: null,
          deadlineMs,
          endsAt: deadlineMs,
          remainingSec: sessionLength,
          runId,
          sessionCount: get().sessionCount + 1,
          focusedSec: null,
          runXp: null,
        });
      },
      pause: (nowMs = Date.now()) => {
        const snapshot = get();
        if (snapshot.status !== "running") return;
        set({
          status: "paused",
          pausedAtMs: nowMs,
          remainingSec: remainingSecondsForRun(snapshot, nowMs),
          deadlineMs: null,
          endsAt: null,
        });
      },
      resume: (nowMs = Date.now()) => {
        const snapshot = get();
        if (snapshot.status !== "paused") return;
        // An expired pause resumes with a due deadline so completion still runs.
        const remainingSec = Math.max(0, snapshot.remainingSec);
        const deadlineMs = nowMs + remainingSec * 1000;
        set({
          status: "running",
          pausedAtMs: null,
          deadlineMs,
          endsAt: deadlineMs,
          remainingSec,
          // Imported pauses predate run ids; mint one so completion awards
          // exactly once per run.
          runId: snapshot.runId ?? makeFocusRunId(nowMs),
        });
      },
      resetRun: () =>
        set((snapshot) => {
          // An explicit reset is where a queued next-run length takes effect.
          const sessionLength = snapshot.nextSessionLength ?? snapshot.sessionLength;
          return {
            status: "idle",
            sessionLength,
            nextSessionLength: null,
            deadlineMs: null,
            endsAt: null,
            runId: null,
            startedAtMs: null,
            pausedAtMs: null,
            focusedSec: null,
            runXp: null,
            remainingSec: sessionLength,
          };
        }),
      selectTarget: (target) =>
        set((snapshot) => {
          const sessionLength = snapshot.nextSessionLength ?? snapshot.sessionLength;
          return {
            selectedTarget: target,
            status: "idle",
            sessionLength,
            nextSessionLength: null,
            deadlineMs: null,
            endsAt: null,
            runId: null,
            startedAtMs: null,
            pausedAtMs: null,
            focusedSec: null,
            runXp: null,
            remainingSec: sessionLength,
          };
        }),
      setSessionLength: (sessionLength) => {
        const snapshot = get();
        // A live run keeps its frozen length and deadline, and a completed one
        // keeps the length its receipt reports; the choice is queued for the
        // next run. Choosing the active length clears it.
        if (snapshot.status !== "idle") {
          set({
            nextSessionLength:
              sessionLength === snapshot.sessionLength ? null : sessionLength,
          });
          return;
        }
        set({ sessionLength, nextSessionLength: null, remainingSec: sessionLength });
      },
      completeRun: (early = false) => {
        const snapshot = get();
        const { awardedRunId, status } = snapshot;
        const remaining = remainingSecondsForRun(snapshot);
        const focusedSec = snapshot.sessionLength - remaining;
        const finishable = early
          ? (status === "running" || status === "paused") &&
            focusedSec >= FOCUS_MIN_LOG_SECONDS
          : status === "running" && remaining === 0;
        // Imported pauses predate run ids.
        const runId = snapshot.runId ?? (early ? makeFocusRunId() : null);
        if (!finishable || !runId) return null;

        set({
          status: "complete",
          deadlineMs: null,
          endsAt: null,
          remainingSec: 0,
          runId,
          awardedRunId: runId,
          focusedSec,
          runXp: null,
          lastRun: snapshot.selectedTarget &&
            { target: snapshot.selectedTarget, sessionLength: snapshot.sessionLength },
        });
        return awardedRunId === runId ? null : snapshot;
      },
      setRunXp: (runId, runXp) => {
        const snapshot = get();
        if (snapshot.status === "complete" && snapshot.runId === runId) set({ runXp });
      },
    }),
    {
      name: FOCUS_TIMER_STORAGE_KEY,
      partialize: (snapshot) => ({
        ownerId: currentFocusAccountId(),
        selectedTarget: snapshot.selectedTarget,
        sessionLength: snapshot.sessionLength,
        nextSessionLength: snapshot.nextSessionLength,
        status: snapshot.status,
        deadlineMs: snapshot.deadlineMs,
        endsAt: snapshot.endsAt,
        remainingSec: snapshot.remainingSec,
        startedAtMs: snapshot.startedAtMs,
        pausedAtMs: snapshot.pausedAtMs,
        runId: snapshot.runId,
        sessionCount: snapshot.sessionCount,
        awardedRunId: snapshot.awardedRunId,
        focusedSec: snapshot.focusedSec,
        hideNotificationTitle: snapshot.hideNotificationTitle,
        lastRun: snapshot.lastRun,
        hideSeconds: snapshot.hideSeconds,
        dailyGoalMin: snapshot.dailyGoalMin,
        // A request does not outlive its document, so never persist "pending".
        runXp: snapshot.runXp === "pending" ? null : snapshot.runXp,
      }),
    },
  ),
);

// Everything in memory belongs to the account that just left. Clearing it
// writes a blank record, so what storage held for the new one is put back.
onFocusAccountChange(() => {
  const raw = window.localStorage.getItem(FOCUS_TIMER_STORAGE_KEY);
  useFocusTimerStore.setState({ ...initialFocusTimerData });
  if (raw === null) {
    window.localStorage.removeItem(FOCUS_TIMER_STORAGE_KEY);
    return;
  }
  window.localStorage.setItem(FOCUS_TIMER_STORAGE_KEY, raw);
  void useFocusTimerStore.persist.rehydrate();
});
