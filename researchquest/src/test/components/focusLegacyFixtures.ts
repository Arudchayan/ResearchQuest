import { FOCUS_SESSION_STORAGE_KEY, type FocusSessionSnapshot, type SelectedTarget } from "../../components/focus/focusUtils";

export function saveFocusSession(snapshot: FocusSessionSnapshot): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(
    FOCUS_SESSION_STORAGE_KEY,
    JSON.stringify(snapshot),
  );
}

export function clearStoredFocusSession(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(FOCUS_SESSION_STORAGE_KEY);
}

/** Persist in-progress Focus state. A live `deadline` is written through so a
 * remount can resume the countdown instead of freezing at `timeLeft`. */
export function persistPausedFocusSession(input: {
  selectedTarget: SelectedTarget | null;
  sessionLength: number;
  liveIsRunning: boolean;
  liveStartedAt: number | null;
  deadline?: number | null;
  timeLeft: number;
  hasCompletedSession: boolean;
  sessionCount: number;
  keepAlive: boolean;
}): number {
  const remaining = input.timeLeft;
  const hasActiveSession =
    input.liveIsRunning ||
    input.hasCompletedSession ||
    input.keepAlive ||
    (input.selectedTarget !== null && remaining < input.sessionLength);
  if (!hasActiveSession) {
    clearStoredFocusSession();
    return remaining;
  }
  saveFocusSession({
    version: 1,
    selectedTarget: input.selectedTarget,
    sessionLength: input.sessionLength,
    isRunning: input.liveIsRunning,
    startedAt: input.liveIsRunning ? input.liveStartedAt : null,
    deadline:
      input.liveIsRunning && typeof input.deadline === "number"
        ? input.deadline
        : null,
    timeLeft: remaining,
    hasCompletedSession: input.hasCompletedSession,
    sessionCount: input.sessionCount,
  });
  return remaining;
}
