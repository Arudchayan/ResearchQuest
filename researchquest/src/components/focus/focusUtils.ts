import { taskSubtasks } from "../../utils/taskSubtasks";
import type { Note, Paper, Task } from "../../types/database";
import { deriveTitleFromMarkdown } from "../../utils/text";

export type FocusEntityType = "note" | "paper" | "task";
export type FocusTargetType = FocusEntityType | "freeform";

export interface SelectedTarget {
  type: FocusTargetType;
  id: string;
  title?: string;
}

export type CollapsedGroups = Record<FocusEntityType, boolean>;

export type CollapsiblePanel = "suggestions";

export const FOCUS_SESSION_STORAGE_KEY = "rq_focus_session";
export const FOCUS_TIMER_STORAGE_KEY = "researchquest-focus-timer";
export const FOCUS_LEASE_STORAGE_KEY = "researchquest-focus-owner";
/** Longer than a fully throttled hidden-tab heartbeat so its owner keeps the run. */
export const FOCUS_LEASE_TTL_MS = 75_000;

/** Heartbeat record of the tab that is running the shared Focus clock. */
export interface FocusLease {
  tabId: string;
  runId: string | null;
  at: number;
}

export function readFocusLease(): FocusLease | null {
  try {
    const raw = window.localStorage.getItem(FOCUS_LEASE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<FocusLease> | null;
    if (!parsed || typeof parsed.tabId !== "string" || typeof parsed.at !== "number") {
      return null;
    }
    return { tabId: parsed.tabId, runId: parsed.runId ?? null, at: parsed.at };
  } catch {
    return null;
  }
}

export interface FocusSessionSnapshot {
  version: 1;
  selectedTarget: SelectedTarget | null;
  sessionLength: number;
  isRunning: boolean;
  startedAt: number | null;
  /** Wall-clock epoch ms the live run ends. Absent on pre-fix snapshots. */
  deadline?: number | null;
  timeLeft: number;
  hasCompletedSession: boolean;
  sessionCount?: number;
}

function isFocusSessionSnapshot(value: unknown): value is FocusSessionSnapshot {
  if (typeof value !== "object" || value === null) return false;
  const snapshot = value as Record<string, unknown>;
  if (snapshot["version"] !== 1) return false;
  if (
    typeof snapshot["sessionLength"] !== "number" ||
    snapshot["sessionLength"] <= 0
  ) {
    return false;
  }
  if (typeof snapshot["isRunning"] !== "boolean") return false;
  if (typeof snapshot["hasCompletedSession"] !== "boolean") return false;
  if (typeof snapshot["timeLeft"] !== "number" || snapshot["timeLeft"] < 0) {
    return false;
  }
  const sessionCount = snapshot["sessionCount"];
  if (
    sessionCount !== undefined &&
    (typeof sessionCount !== "number" ||
      !Number.isInteger(sessionCount) ||
      sessionCount < 0)
  ) {
    return false;
  }
  if (
    snapshot["startedAt"] !== null &&
    typeof snapshot["startedAt"] !== "number"
  ) {
    return false;
  }
  const deadline = snapshot["deadline"];
  if (
    deadline !== undefined &&
    deadline !== null &&
    (typeof deadline !== "number" || deadline < 0)
  ) {
    return false;
  }
  const target = snapshot["selectedTarget"];
  return target === null || isSelectedFocusTarget(target);
}

function isSelectedFocusTarget(target: unknown): target is SelectedTarget {
  if (typeof target !== "object" || target === null) return false;
  const selected = target as Record<string, unknown>;
  return (
    (selected["type"] === "note" ||
      selected["type"] === "paper" ||
      selected["type"] === "task" ||
      selected["type"] === "freeform") &&
    typeof selected["id"] === "string" &&
    selected["id"].length > 0 &&
    (selected["title"] === undefined || typeof selected["title"] === "string")
  );
}

export function loadStoredFocusSession(): FocusSessionSnapshot | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(FOCUS_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isFocusSessionSnapshot(parsed)) return null;
    return { ...parsed, sessionCount: parsed.sessionCount ?? 1 };
  } catch {
    return null;
  }
}

/**
 * Deadline-derived remaining. Wall time always counts — hidden tabs,
 * navigation, unmount, and reloads cannot stall or freeze the countdown:
 * - snapshot with a `deadline` → `deadline - now`;
 * - snapshot with a `startedAt` anchor (pre-fix) → the deadline is
 *   reconstructed as `startedAt + sessionLength`;
 * - otherwise (explicitly paused, anchor cleared) → frozen `timeLeft`.
 */
export function remainingSecondsOnRestore(
  snapshot: FocusSessionSnapshot,
  now = Date.now(),
): number {
  if (typeof snapshot.deadline === "number") {
    return Math.max(0, Math.ceil((snapshot.deadline - now) / 1000));
  }
  if (typeof snapshot.startedAt === "number") {
    return Math.max(
      0,
      Math.ceil(
        (snapshot.startedAt + snapshot.sessionLength * 1000 - now) / 1000,
      ),
    );
  }
  return Math.max(0, Math.floor(snapshot.timeLeft));
}

/** Remount of an in-progress snapshot must show Continue even at full duration. */
export function restoredSessionNeedsContinue(
  snapshot: FocusSessionSnapshot | null,
): boolean {
  if (!snapshot || snapshot.hasCompletedSession || !snapshot.selectedTarget) {
    return false;
  }
  if (typeof snapshot.deadline === "number") return true;
  return (
    snapshot.isRunning ||
    snapshot.startedAt !== null ||
    snapshot.timeLeft < snapshot.sessionLength ||
    (snapshot.sessionCount ?? 0) > 0
  );
}

function remainingSecondsFromPersistState(
  state: {
    status?: unknown;
    deadlineMs?: unknown;
    remainingSec?: unknown;
  },
  now: number,
): number {
  if (
    state.status === "running" &&
    typeof state.deadlineMs === "number"
  ) {
    return Math.max(0, Math.ceil((state.deadlineMs - now) / 1000));
  }
  if (typeof state.remainingSec === "number") {
    return Math.max(0, Math.floor(state.remainingSec));
  }
  return 0;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** Read a usable timer without writing storage or loading the lazy store. */
function readPersistedFocusTimer(): FocusTimerRecord | null {
  try {
    const raw = window.localStorage.getItem(FOCUS_TIMER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { state?: Record<string, unknown>; version?: number } | null;
    const state = parsed?.state;
    if (!state) return null;
    const { status, sessionLength, remainingSec, selectedTarget, runId, deadlineMs } = state;
    if (!isFiniteNumber(sessionLength) || sessionLength <= 0 ||
        !isFiniteNumber(remainingSec) || remainingSec < 0) return null;

    const hasTarget = isSelectedFocusTarget(selectedTarget);
    const hasRunId = typeof runId === "string" && runId.length > 0;
    // A valid reset wins over any older mirror. A partial record must not.
    if (status === "idle") {
      return (selectedTarget === null || hasTarget) && runId === null && deadlineMs === null
        ? { ...parsed, state } : null;
    }
    if (!hasTarget) return null;
    if (status === "running" && hasRunId && isFiniteNumber(deadlineMs) && deadlineMs > 0) {
      return { ...parsed, state };
    }
    if (deadlineMs !== null) return null;
    if ((status === "paused" && (hasRunId || runId === null)) ||
        (status === "complete" && hasRunId && remainingSec === 0)) {
      return { ...parsed, state };
    }
    return null;
  } catch {
    return null;
  }
}

export function hasInProgressFocusTimer(): boolean {
  const status = readPersistedFocusTimer()?.state["status"];
  return status === "running" || status === "paused";
}

type FocusTimerRecord = { state: Record<string, unknown>; version?: number };

/** The same record with a running clock stopped at `now`. */
function pausedRecord(record: FocusTimerRecord, now: number): FocusTimerRecord {
  if (record.state["status"] !== "running") return record;
  return {
    ...record,
    state: {
      ...record.state,
      status: "paused",
      pausedAtMs: now,
      remainingSec: remainingSecondsFromPersistState(record.state, now),
      deadlineMs: null,
      endsAt: null,
    },
  };
}

let focusAccountId: string | undefined;
let accountListener: (() => void) | undefined;

/** Stamped on every timer record so it can be told whose it is. */
export function currentFocusAccountId(): string | undefined {
  return focusAccountId;
}

/** The lazy timer store registers here to drop what it holds in memory. */
export function onFocusAccountChange(listener: () => void): void {
  accountListener = listener;
}

export function parkedFocusTimerKey(userId: string): string {
  return `${FOCUS_TIMER_STORAGE_KEY}:${userId}`;
}

/**
 * Give the shared timer record to the account now confirmed on this device.
 * Another account's run is paused and set aside under its own key, and comes
 * back when that account does. A record with no owner predates this and goes to
 * whoever is signed in, or is dropped when nobody is.
 */
export function bindFocusAccount(userId: string | undefined, now = Date.now()): void {
  const changed = userId !== focusAccountId;
  focusAccountId = userId;
  try {
    const storage = window.localStorage;
    let raw = storage.getItem(FOCUS_TIMER_STORAGE_KEY);
    let record: FocusTimerRecord | null = null;
    try {
      record = raw ? (JSON.parse(raw) as FocusTimerRecord) : null;
    } catch {
      // Unreadable: treated as unowned.
    }
    let owner = record?.state?.["ownerId"];
    if (typeof owner === "string" && owner !== userId) {
      storage.setItem(parkedFocusTimerKey(owner), JSON.stringify(pausedRecord(record!, now)));
      storage.removeItem(FOCUS_TIMER_STORAGE_KEY);
      raw = record = null;
      owner = undefined;
    }
    if (!owner) {
      const parked = userId ? storage.getItem(parkedFocusTimerKey(userId)) : null;
      if (parked) {
        storage.setItem(FOCUS_TIMER_STORAGE_KEY, parked);
        storage.removeItem(parkedFocusTimerKey(userId!));
      } else if (record?.state && userId) {
        storage.setItem(FOCUS_TIMER_STORAGE_KEY, JSON.stringify({
          ...record, state: { ...record.state, ownerId: userId },
        }));
      } else if (raw) {
        storage.removeItem(FOCUS_TIMER_STORAGE_KEY);
      }
    }
  } catch {
    // Storage unavailable: nothing persisted to hand over.
  }
  if (changed) accountListener?.();
}

/** Prepare storage before the lazy timer store hydrates in a new document. */
export function prepareFocusTimerStorageForNewDocument(now = Date.now()): void {
  if (typeof window === "undefined") return;
  try {
    const current = readPersistedFocusTimer();
    const lease = readFocusLease();
    if (current?.state["status"] === "running" && lease && now - lease.at < FOCUS_LEASE_TTL_MS) {
      // Another live tab owns this run. Opening a new document must not pause
      // it: the new tab follows read-only until an explicit take-over.
      return;
    }
    if (current?.state["status"] === "running") {
      window.localStorage.setItem(FOCUS_TIMER_STORAGE_KEY, JSON.stringify(pausedRecord(current, now)));
    } else if (!current) {
      const legacy = loadStoredFocusSession();
      if (!legacy || (!legacy.hasCompletedSession && !restoredSessionNeedsContinue(legacy))) return;

      // The old boot path held legacy runs at their last saved time. The
      // current format instead freezes a running run at its deadline remaining.
      const imported = legacyImportForStore({
        ...legacy, isRunning: false, startedAt: null, deadline: null,
      }, now);
      if (!imported) return;
      window.localStorage.setItem(FOCUS_TIMER_STORAGE_KEY, JSON.stringify({
        state: { ...imported, endsAt: imported.deadlineMs },
        version: 0,
      }));
    }

    // A write exception leaves the source recoverable. An existing current
    // record, even idle, wins over an older mirror of the same run.
    window.localStorage.removeItem(FOCUS_SESSION_STORAGE_KEY);
  } catch {
    // Storage might be unavailable or full. Never drop a legacy run on failure.
  }
}

/** Wine Ctrl+Shift+R / hard document reload. Not Playwright live-heap reload. */
export const FOCUS_DOCUMENT_RELOAD_START_QUIET_MS = 1000;

export function isFocusDocumentReload(): boolean {
  if (typeof performance === "undefined") return false;
  try {
    const entries = performance.getEntriesByType("navigation");
    const nav = entries[0] as PerformanceNavigationTiming | undefined;
    return nav?.type === "reload";
  } catch {
    return false;
  }
}

/**
 * One-way mapping of a legacy `rq_focus_session` snapshot into the live
 * focus-timer store shape. A live snapshot (deadline, or a `startedAt` anchor
 * whose deadline reconstructs as `startedAt + sessionLength`) resumes running
 * — or completes on mount when already expired. Snapshots without any anchor
 * restore as a paused Continue-hold at the last painted `timeLeft`, so no
 * spurious wall-clock jump or award can occur. Every live import mints a run
 * id so completion awards exactly once per run.
 */
export function legacyImportForStore(
  snapshot: FocusSessionSnapshot | null,
  now = Date.now(),
): {
  selectedTarget: SelectedTarget | null;
  sessionLength: number;
  status: "running" | "paused" | "complete";
  deadlineMs: number | null;
  remainingSec: number;
  startedAtMs: number | null;
  runId: string | null;
  sessionCount: number;
  awardedRunId: string | null;
} | null {
  if (!snapshot || !snapshot.selectedTarget) return null;
  if (snapshot.hasCompletedSession) {
    return {
      selectedTarget: snapshot.selectedTarget,
      sessionLength: snapshot.sessionLength,
      status: "complete",
      deadlineMs: null,
      remainingSec: 0,
      startedAtMs: snapshot.startedAt,
      runId: `legacy-${snapshot.startedAt ?? "none"}`,
      sessionCount: snapshot.sessionCount ?? 0,
      awardedRunId: `legacy-${snapshot.startedAt ?? "none"}`,
    };
  }
  const anchorDeadlineMs =
    typeof snapshot.deadline === "number"
      ? snapshot.deadline
      : typeof snapshot.startedAt === "number"
        ? snapshot.startedAt + snapshot.sessionLength * 1000
        : null;
  if (snapshot.isRunning && anchorDeadlineMs !== null) {
    return {
      selectedTarget: snapshot.selectedTarget,
      sessionLength: snapshot.sessionLength,
      status: "running",
      deadlineMs: anchorDeadlineMs,
      remainingSec: remainingSecondsOnRestore(snapshot, now),
      startedAtMs: snapshot.startedAt,
      runId: makeLegacyFocusRunId(now),
      sessionCount: snapshot.sessionCount ?? 0,
      awardedRunId: null,
    };
  }
  return {
    selectedTarget: snapshot.selectedTarget,
    sessionLength: snapshot.sessionLength,
    status: "paused",
    deadlineMs: null,
    remainingSec: remainingSecondsOnRestore(snapshot, now),
    startedAtMs: null,
    runId: makeLegacyFocusRunId(now),
    sessionCount: snapshot.sessionCount ?? 0,
    awardedRunId: null,
  };
}

function makeLegacyFocusRunId(nowMs = Date.now()): string {
  return `legacy-${nowMs.toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function formatTime(seconds: number) {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

/** The target chosen in Focus, read without loading the timer store. */
export function readDailyGoalMin(): number | null {
  const minutes = readPersistedFocusTimer()?.state["dailyGoalMin"];
  return typeof minutes === "number" && minutes > 0 ? minutes : null;
}

/** Progress towards the chosen daily Focus target, from recorded minutes. */
export function dailyGoalLabel(goalMin: number, doneMin: number): string {
  return doneMin < goalMin
    ? `${goalMin - doneMin} of ${goalMin} min left today`
    : `Daily target of ${goalMin} min met`;
}

export function extractNoteSummary(note: Note) {
  const raw =
    note.title || deriveTitleFromMarkdown(note.markdown_body);
  return raw.replace(/[#*_`>-]/g, "").trim() || "Untitled note";
}

export function extractNotePreview(note: Note) {
  const plain = note.markdown_body
    .replace(/[#*_`>-]/g, "")
    .replace(/\[(.*?)\]\(.*?\)/g, "$1");
  return (
    plain.trim().slice(0, 220) ||
    "No content yet. Use this focus block to capture your first thoughts."
  );
}

export function extractPaperPreview(paper: Paper) {
  if (paper.abstract) {
    return paper.abstract;
  }
  return "No abstract saved yet. Add highlights once you complete this focus sprint.";
}

export function extractTaskPreview(task: Task) {
  const checklist = taskSubtasks(task).map(item => `${item.done ? "✓" : "○"} ${item.title}`).join("\n");
  return [task.description, checklist].filter(Boolean).join("\n\n")
    || "Break this task into the next concrete step during your focus session.";
}

export function resolveFocusTitle(
  target: SelectedTarget | null,
  item: Note | Paper | Task | null,
): string {
  if (!target) return "Nothing selected yet";
  switch (target.type) {
    case "freeform":
      return target.title?.trim() || "Free focus";
    case "note":
      return item ? extractNoteSummary(item as Note) : "Nothing selected yet";
    case "paper":
      return item ? (item as Paper).title : "Nothing selected yet";
    case "task":
      return item ? (item as Task).title : "Nothing selected yet";
    default: {
      const _exhaustive: never = target.type;
      return _exhaustive;
    }
  }
}
