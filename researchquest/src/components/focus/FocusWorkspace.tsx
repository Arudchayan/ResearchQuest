import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import {
  Clock,
  Play,
  Pause,
  RotateCcw,
  Flag,
  Target,
  BookOpen,
  FileText,
  CheckSquare,
  Sparkles,
  Info,
  Volume2,
  VolumeX,
  Bell,
  BellOff,
  Eye,
  EyeOff,
} from "lucide-react";
import { useNotes } from "../../hooks/useNotes";
import { usePapers } from "../../hooks/usePapers";
import { useTasks } from "../../hooks/useTasks";
import { useAppStore } from "../../store/appStore";
import { useShellStore } from "../../store/shellStore";
import { navigateToView } from "../../lib/softNavigation";
import {
  resolveTodayTasks,
  useTodayPlanStore,
} from "../../store/todayPlanStore";
import type { Note, Paper, Task } from "../../types/database";
import {
  awardXP,
  FOCUS_MIN_SESSION_MINUTES,
  FOCUS_XP_DAILY_CAP,
  notifyGamificationResult,
  xpForFocusSession,
} from "../../utils/gamification";
import {
  playTimerCompleteSound,
  showTimerCompleteNotification,
  requestNotificationPermission,
  warmupAudio,
} from "../../utils/alerts";
import { toast } from "sonner";
import { logger } from "../../utils/logger";
import { formatDueCaption, formatDueDate } from "../../utils/time";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader } from "../ui/card";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { Input } from "../ui/input";
import { PageHeader } from "../ui/PageHeader";
import {
  type FocusEntityType,
  type SelectedTarget,
  type CollapsedGroups,
  type CollapsiblePanel,
  formatTime,
  dailyGoalLabel,
  extractNoteSummary,
  extractNotePreview,
  extractPaperPreview,
  extractTaskPreview,
  resolveFocusTitle,
  isFocusDocumentReload,
  FOCUS_DOCUMENT_RELOAD_START_QUIET_MS,
} from "./focusUtils";
import {
  remainingSecondsForRun,
  initialFocusTimerData,
  FOCUS_MIN_LOG_SECONDS,
  FOCUS_TIMER_STORAGE_KEY,
  useFocusTimerStore,
} from "../../store/focusTimerStore";
import { saveFocusRecording, useFocusRecording, type FocusSessionRow } from "./focusRecording";
import { FocusTargetAside } from "./FocusTargetAside";
import { FocusHistoryExport } from "./FocusHistoryExport";
import { FocusStatusAnnouncer } from "./FocusStatusAnnouncer";
import { useChooseTarget } from "./useChooseTarget";
import { isArchivedNote } from "../../utils/noteArchive";
import { claimFocusLease, isFocusLeaseHeldByOtherTab, useFocusTabLease } from "./focusTabLease";

const MIN_CUSTOM_MINUTES = 1;
const MAX_CUSTOM_MINUTES = 180;

/** Returns a message for anything other than a whole number of minutes in range. */
function validateCustomDuration(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  if (!/^\d+$/.test(value)) {
    return "Enter a whole number of minutes, without decimals or signs.";
  }
  const minutes = Number(value);
  if (minutes < MIN_CUSTOM_MINUTES || minutes > MAX_CUSTOM_MINUTES) {
    return `Choose between ${MIN_CUSTOM_MINUTES} and ${MAX_CUSTOM_MINUTES} minutes.`;
  }
  return null;
}

type PendingStep =
  | { kind: "switch"; target: SelectedTarget }
  | { kind: "reset" }
  | { kind: "finish" }
  | { kind: "repeat"; sessionLength: number }
  | { kind: "start"; minutes: number };

/** Time of day, with the date once it is no longer today. */
function formatPausedAt(ms: number): string {
  const at = new Date(ms);
  return at.toDateString() === new Date().toDateString()
    ? at.toLocaleTimeString([], { timeStyle: "short" })
    : at.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

/** Only the server's answer is shown as earned; anything else says what it is. */
function receiptXpLabel(minutes: number, runXp: number | "pending" | null): string {
  const nominal = xpForFocusSession(minutes);
  if (!nominal) return `No XP under ${FOCUS_MIN_SESSION_MINUTES} min`;
  if (runXp === "pending") return "XP pending";
  if (runXp === null) return "XP not confirmed";
  if (runXp === 0) return "No XP added (daily cap reached)";
  return runXp < nominal ? `+${runXp} XP (daily cap)` : `+${runXp} XP`;
}

const recordingLabels = {
  saving: "Saving session…",
  retrying: "Saving session…",
  recorded: "Session recorded",
  unconfirmed: "Session save not confirmed",
};

/** Today's tasks first, then other open ones. */
function suggestedTasks(
  tasks: Task[],
  todayPlan: Parameters<typeof resolveTodayTasks>[1],
  matches: (title: string) => boolean,
) {
  const todayQueue = resolveTodayTasks(tasks, todayPlan);
  const todayIds = new Set(todayQueue.map((task) => task.id));
  const taskItems = [];
  const MAX_TASK_SUGGESTIONS = 20;
  for (let i = 0; i < todayQueue.length; i++) {
    if (taskItems.length === MAX_TASK_SUGGESTIONS) break;
    const task = todayQueue[i];
    if (!matches(task.title)) continue;
    taskItems.push({
      id: task.id,
      title: task.title,
      meta: task.due_date ? formatDueDate(task.due_date) : "Today",
      planned: true,
    });
  }
  for (let i = 0; i < tasks.length; i++) {
    if (taskItems.length === MAX_TASK_SUGGESTIONS) break;
    const task = tasks[i];
    if (task.completed || todayIds.has(task.id) || !matches(task.title)) continue;
    taskItems.push({
      id: task.id,
      title: task.title,
      meta: task.due_date ? formatDueDate(task.due_date) : "No due date",
    });
  }
  return taskItems;
}

interface FocusWorkspaceProps {
  userId: string | undefined;
}

export function FocusWorkspace({ userId }: FocusWorkspaceProps) {
  const { notes, loading: notesLoading } = useNotes(userId);
  const { papers, loading: papersLoading } = usePapers(userId);
  const { tasks, loading: tasksLoading, completeTask, markTaskDone } = useTasks(userId, {
    owner: false,
  });
  const syncErrors = useShellStore((state) => state.dataSyncErrors);
  const todayPlan = useTodayPlanStore(
    useShallow(({ dayKey, orderedIds, displayOrder }) => ({ dayKey, orderedIds, displayOrder })),
  );
  const pendingFocusTaskId = useTodayPlanStore(
    (state) => state.pendingFocusTaskId,
  );

  const setSelectedNote = useAppStore((state) => state.setSelectedNote);
  const setSelectedPaper = useAppStore((state) => state.setSelectedPaper);

  // Countdown authority: the live focus-timer store (deadline-derived,
  // persisted). Local state below is display/config UI only.
  const timerStatus = useFocusTimerStore((state) => state.status);
  const storeDeadlineMs = useFocusTimerStore((state) => state.deadlineMs);
  const storeRemainingSec = useFocusTimerStore((state) => state.remainingSec);
  const storeRunId = useFocusTimerStore((state) => state.runId);
  const storeSessionCount = useFocusTimerStore((state) => state.sessionCount);
  const selectedTarget = useFocusTimerStore((state) => state.selectedTarget);
  const sessionLength = useFocusTimerStore((state) => state.sessionLength);
  const nextSessionLength = useFocusTimerStore((state) => state.nextSessionLength);
  const focusedSec = useFocusTimerStore((state) => state.focusedSec);
  const pausedAtMs = useFocusTimerStore((state) => state.pausedAtMs);
  const isRunning = timerStatus === "running";
  const hasCompletedSession = timerStatus === "complete";
  // Only one tab drives a live run; others follow read-only until take-over.
  const rehydrateTimer = useCallback(() => useFocusTimerStore.persist.rehydrate(), []);
  const { following, takeOver } = useFocusTabLease(isRunning, storeRunId, rehydrateTimer);
  const followingRef = useRef(following);
  followingRef.current = following;

  const applyTargetSelection = useCallback((target: SelectedTarget) => {
    useFocusTimerStore.getState().selectTarget(target);
  }, []);

  // Anything that would end a live run is held until the user confirms. One
  // dialog serves every such step; idle and finished runs act immediately.
  const [pending, setPending] = useState<PendingStep | null>(null);
  const dialogOpener = useRef<HTMLElement | null>(null);
  const askFirst = useCallback((step: PendingStep) => {
    dialogOpener.current = document.activeElement as HTMLElement | null;
    setPending(step);
  }, []);
  const requestTargetSelection = useCallback(
    (target: SelectedTarget) => {
      if (followingRef.current) {
        toast.info("Another tab is running this session. Take over there to change it.");
        return;
      }
      const { selectedTarget: current, status } = useFocusTimerStore.getState();
      if (current?.type === target.type && current.id === target.id &&
          (target.type !== "freeform" || current.title === target.title)) {
        return;
      }
      if (status === "running" || status === "paused") {
        askFirst({ kind: "switch", target });
        return;
      }
      applyTargetSelection(target);
    },
    [applyTargetSelection, askFirst],
  );

  // Consumed on every change (not just mount) so KeepAlive-hidden panes
  // still pick up Today → Focus navigations, including soft-navigation
  // no-ops where the component never remounts. This explicit handoff is the
  // only global path that retargets Focus; browsing tasks elsewhere
  // (selectedTask) never does. It stays queued while tasks are still loading.
  useEffect(() => {
    if (!pendingFocusTaskId) return;
    const found = tasks.some((task) => task.id === pendingFocusTaskId);
    if (!found && tasksLoading) return;
    useTodayPlanStore.getState().consumePendingFocusTaskId();
    if (!found) {
      toast.info("That task is no longer available to focus on. Pick another target.");
      return;
    }
    requestTargetSelection({ type: "task", id: pendingFocusTaskId });
  }, [pendingFocusTaskId, tasks, tasksLoading, requestTargetSelection]);
  // Displayed countdown. While running it is re-derived from the deadline on
  // every tick; otherwise it mirrors the store's frozen remaining.
  const [timeLeft, setTimeLeft] = useState(() =>
    remainingSecondsForRun(useFocusTimerStore.getState()),
  );
  const [customMinutes, setCustomMinutes] = useState("");
  const [customDurationTouched, setCustomDurationTouched] = useState(false);
  const runXp = useFocusTimerStore((state) => state.runXp);
  const hideTitle = useFocusTimerStore((state) => state.hideNotificationTitle);
  const hideSeconds = useFocusTimerStore((state) => state.hideSeconds);
  const dailyGoalMin = useFocusTimerStore((state) => state.dailyGoalMin);
  const todaySec = useShellStore((state) => state.focusSessionSecondsToday);
  const focusRecording = useFocusRecording((state) => state.receipt);
  const recording = hasCompletedSession &&
    focusRecording?.runId === storeRunId && focusRecording.userId === userId
    ? focusRecording
    : null;
  const recordingLabel = recording ? recordingLabels[recording.status] : "";
  const resetButton = useRef<HTMLButtonElement>(null);
  const [showOnboarding, setShowOnboarding] = useState(() => {
    if (typeof window === "undefined") {
      return true;
    }
    return (
      window.localStorage.getItem("rq_focus_onboarding_dismissed") !== "true"
    );
  });
  const [collapsedGroups, setCollapsedGroups] = useState<CollapsedGroups>({
    note: false,
    paper: false,
    task: false,
  });
  const [freeformDraft, setFreeformDraft] = useState("");
  const [query, setQuery] = useState("");
  const [collapsedPanels, setCollapsedPanels] = useState<
    Record<CollapsiblePanel, boolean>
  >({
    suggestions: false,
  });
  const [isSoundEnabled, setIsSoundEnabled] = useState(true);
  const [isNotificationEnabled, setIsNotificationEnabled] = useState(true);

  // ⚡ PERFORMANCE OPTIMIZATION: Use Array.find() instead of pre-computing Maps for single lookups
  // This avoids O(N) memory allocation and iteration on every list update when we only need to find one item
  const selectedItem = useMemo(() => {
    if (!selectedTarget) return null;
    if (selectedTarget.type === "note") {
      return notes.find((note) => note.id === selectedTarget.id) || null;
    }
    if (selectedTarget.type === "paper") {
      return papers.find((paper) => paper.id === selectedTarget.id) || null;
    }
    if (selectedTarget.type === "task") {
      return tasks.find((task) => task.id === selectedTarget.id) || null;
    }
    if (selectedTarget.type === "freeform") {
      return null;
    }
    const _exhaustive: never = selectedTarget.type;
    return _exhaustive;
  }, [notes, papers, tasks, selectedTarget]);

  const completeSession = useCallback((early = false) => {
    const completed = useFocusTimerStore.getState().completeRun(early);
    if (!completed) return;
    const { selectedTarget: completedTarget } = completed;
    // What was actually focused, which "Finish early" makes shorter than the preset.
    const { runId, focusedSec } = useFocusTimerStore.getState();
    const completedLength = focusedSec ?? completed.sessionLength;

    // Whoever clicked "Finish early" is already looking; no alarm needed.
    if (!early && isSoundEnabled) {
      playTimerCompleteSound();
    }

    if (!early && isNotificationEnabled) {
      // Lock screens can show the body, so the title is only there if wanted.
      const body = useFocusTimerStore.getState().hideNotificationTitle
        ? "Your focus session is complete."
        : `You completed your session on ${resolveFocusTitle(completedTarget, selectedItem as Note | Paper | Task | null)}.`;

      showTimerCompleteNotification("Focus session complete!", { body });
    }

    // The one in-app finish signal (sonner announces it): it does not depend on
    // sound, notification permission, XP, or Focus being the view on screen.
    const focusedMinutes = Math.floor(completedLength / 60);
    toast.success("Focus session complete!", {
      description: `You completed ${focusedMinutes} ${focusedMinutes === 1 ? "minute" : "minutes"} of focus.`,
      // Longer than the app's default: the run may have ended on another view.
      duration: 8000,
      ...(completedTarget?.type === "task"
        ? {
            action: {
              label: "Mark task done?",
              onClick: () => {
                void markTaskDone(completedTarget.id);
              },
            },
          }
        : {}),
    });

    if (userId) {
      const durationMinutes = Math.floor(completedLength / 60);
      // Client mirror of the server focus gate (>= 25 min). The award_xp RPC
      // enforces this authoritatively; the gate here only avoids a no-op call.
      // durationMinutes is passed through so the server can verify it.
      const xpEarned = xpForFocusSession(durationMinutes);

      if (xpEarned > 0) {
        const { setRunXp } = useFocusTimerStore.getState();
        setRunXp(runId, "pending");
        awardXP(userId, xpEarned, "complete_focus_session", {
          durationMinutes,
          // One award per run, even if two documents both complete it.
          idempotencyKey: `focus:${userId}:${runId}`,
        })
          .then((result) => {
            setRunXp(runId, result?.xpEarned ?? null);
            notifyGamificationResult(result);
          })
          .catch((err) => {
            setRunXp(runId, null);
            logger.error("Failed to award XP", err);
          });
      }

      const row: FocusSessionRow = {
        id: crypto.randomUUID(),
        user_id: userId,
        duration_seconds: completedLength,
        target_type: completedTarget?.type ?? null,
        // Free focus has no entity; its "freeform" sentinel is not a UUID.
        target_id:
          completedTarget && completedTarget.type !== "freeform"
            ? completedTarget.id
            : null,
        completed_at: new Date().toISOString(),
      };
      void saveFocusRecording({ runId, userId, status: "saving", row });
    }
  }, [
    userId,
    isSoundEnabled,
    isNotificationEnabled,
    selectedItem,
    markTaskDone,
  ]);

  const completeSessionRef = useRef(completeSession);
  completeSessionRef.current = completeSession;
  // Wine Ctrl+Shift+R: hydrate lands Continue, then a reload-burst click /
  // focus-restore keyup hits the same button and would re-arm Pause. Ignore
  // Start/Continue until this timestamp; Pause always works. Gated on
  // navigation type=reload so in-session remounts keep immediate Continue.
  const reloadStartQuietUntilRef = useRef(0);

  useLayoutEffect(() => {
    if (!isFocusDocumentReload()) return;
    const timerState = useFocusTimerStore.getState();
    if (timerState.status === "running" && !isFocusLeaseHeldByOtherTab()) {
      timerState.pause();
    }
  }, []);

  useLayoutEffect(() => {
    if (!isFocusDocumentReload()) return;
    if (
      timerStatus !== "paused" ||
      !selectedTarget ||
      reloadStartQuietUntilRef.current !== 0
    ) {
      return;
    }
    reloadStartQuietUntilRef.current =
      Date.now() + FOCUS_DOCUMENT_RELOAD_START_QUIET_MS;
  }, [timerStatus, selectedTarget]);

  useEffect(() => {
    if (timerStatus !== "running" || storeDeadlineMs == null) return;
    const reconcile = () => {
      const timer = useFocusTimerStore.getState();
      if (timer.status !== "running") return;
      const remaining = remainingSecondsForRun(timer);
      setTimeLeft(remaining);
      // The tab that owns the clock completes the run; followers wait for it.
      if (remaining <= 0 && !followingRef.current) {
        completeSessionRef.current();
      }
    };
    // The browser may throttle the interval in a hidden tab.
    const onVisibilityChange = () => {
      if (!document.hidden && document.visibilityState !== "hidden") reconcile();
    };
    reconcile();
    const timer = window.setInterval(reconcile, 500);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [timerStatus, storeDeadlineMs, storeRunId, following]);

  // While idle/paused/complete the display mirrors the store's frozen value.
  useEffect(() => {
    if (timerStatus === "running") return;
    setTimeLeft(useFocusTimerStore.getState().remainingSec);
  }, [timerStatus, storeRemainingSec, storeRunId]);

  const listLoading = { note: notesLoading, paper: papersLoading, task: tasksLoading };
  const listErrors = { note: syncErrors.notes, paper: syncErrors.papers, task: syncErrors.tasks };
  const effectiveTimeLeft = Math.max(0, timeLeft);
  const isPaused = timerStatus === "paused";
  const isLive = isRunning || isPaused;
  const elapsedSec = isLive ? Math.max(0, sessionLength - effectiveTimeLeft) : 0;
  const receiptSec = focusedSec ?? sessionLength;
  const elapsedMinutes = Math.floor(elapsedSec / 60);
  const subdued = hideSeconds && isLive;

  // The run can end (or be ended from another tab) while its dialog is open.
  useEffect(() => {
    setPending((step) =>
      step && step.kind !== "switch" && (step.kind === "start" || step.kind === "repeat") === isLive
        ? null
        : step,
    );
  }, [isLive]);
  const progress =
    sessionLength > 0
      ? (hasCompletedSession ? (focusedSec ?? sessionLength) : sessionLength - effectiveTimeLeft) /
        sessionLength
      : 0;
  const durationMinutes = Math.floor(sessionLength / 60);
  const sessionOrdinal = Math.max(1, storeSessionCount);

  // Storage is the source of truth across mounts: if the persisted timer key
  // is gone (fresh profile, wiped storage) an in-memory live run is a stale
  // ghost — drop it so a fresh mount never resumes a session that no longer
  // exists anywhere. Runs before the legacy migration below.
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.localStorage.getItem(FOCUS_TIMER_STORAGE_KEY) !== null) return;
    const timerState = useFocusTimerStore.getState();
    if (
      timerState.status !== "idle" ||
      timerState.runId !== null ||
      timerState.selectedTarget !== null ||
      timerState.sessionCount !== 0 ||
      timerState.awardedRunId !== null
    ) {
      useFocusTimerStore.setState({ ...initialFocusTimerData });
    }
  }, []);

  const quickTargets = useMemo(() => {
    // ⚡ PERFORMANCE OPTIMIZATION:
    // Optimize chained array operations (.filter().slice(0, N).map()) with a single-pass for loop.
    // This collects elements and exits early to eliminate full-array O(N) iterations and intermediate array allocations.

    // A search looks through everything loaded, not only the suggestions.
    const needle = query.trim().toLowerCase();
    const matches = (title: string) => title.toLowerCase().includes(needle);
    const limit = needle ? 20 : 4;

    const noteItems = [];
    for (let i = 0; i < notes.length; i++) {
      if (noteItems.length === limit) break;
      const note = notes[i];
      if (isArchivedNote(note) || !matches(extractNoteSummary(note))) continue;
      noteItems.push({
        id: note.id,
        title: extractNoteSummary(note),
        meta: new Date(note.updated_at).toLocaleDateString(),
      });
    }

    const paperItems = [];
    for (let i = 0; i < papers.length; i++) {
      if (paperItems.length === limit) break;
      const paper = papers[i];
      if (needle ? matches(paper.title) : paper.status === "To Read" || paper.status === "Reading") {
        paperItems.push({
          id: paper.id,
          title: paper.title,
          meta: paper.publication_date
            ? (
                parseInt(paper.publication_date.substring(0, 4)) || "No year"
              ).toString()
            : "No year",
        });
      }
    }

    const taskItems = suggestedTasks(tasks, todayPlan, matches);

    return [
      {
        type: "note" as FocusEntityType,
        title: "Notes",
        description: "Recently edited notes ready for synthesis",
        icon: FileText,
        items: noteItems,
      },
      {
        type: "paper" as FocusEntityType,
        title: "Papers",
        description: "Papers waiting for a close read or annotation",
        icon: BookOpen,
        items: paperItems,
      },
      {
        type: "task" as FocusEntityType,
        title: "Tasks",
        description: "Your Today list and other open tasks",
        icon: CheckSquare,
        items: taskItems,
      },
    ];
  }, [notes, papers, tasks, todayPlan, query]);

  const focusInsights = useMemo(() => {
    const insights: { title: string; detail: string }[] = [];

    // ⚡ PERFORMANCE OPTIMIZATION:
    // Compute multiple aggregate statistics in single O(N) passes.
    // This avoids chaining multiple .filter().length calls that create unnecessary
    // intermediate arrays and trigger redundant iterations during render.
    let unreadPapers = 0;
    for (const p of papers) {
      if (p.status === "To Read") unreadPapers++;
    }

    let inProgressTasks = 0;
    for (const t of tasks) {
      if (!t.completed) inProgressTasks++;
    }

    let notesWithoutTitles = 0;
    for (const n of notes) {
      if (!isArchivedNote(n) && (!n.title || n.title.trim() === "")) notesWithoutTitles++;
    }

    if (unreadPapers > 0) {
      insights.push({
        title: `${unreadPapers} paper${unreadPapers === 1 ? "" : "s"} waiting to be read`,
        detail:
          "Pick one and spend a pomodoro extracting key claims and open questions.",
      });
    }

    if (inProgressTasks > 0) {
      insights.push({
        title: "Focus on an in-flight task",
        detail:
          "Use a 45-minute deep work block to unblock your highest priority task.",
      });
    }

    if (notesWithoutTitles > 0) {
      insights.push({
        title: "Name your notes",
        detail:
          "Give untitled notes memorable names while the context is fresh.",
      });
    }

    if (insights.length === 0) {
      insights.push({
        title: "Celebrate the calm",
        detail:
          "No urgent items detected—use focus mode for deliberate exploration or literature review.",
      });
    }

    return insights.slice(0, 3);
  }, [notes, papers, tasks]);

  // The last completed run, offered again when the setup no longer matches it.
  const lastRun = useFocusTimerStore((state) => state.lastRun);
  const lastType = lastRun?.target.type;
  const lastItem = lastType && lastType !== "freeform"
    ? { note: notes, paper: papers, task: tasks }[lastType].find(
        (item: Note | Paper | Task) => item.id === lastRun!.target.id,
      ) ?? null
    : null;
  const lastAvailable = lastType === "freeform" || (lastItem !== null &&
    !(lastType === "task" && (lastItem as Task).completed));
  const canRepeat = lastRun !== null && !isLive &&
    !(lastType !== "freeform" && !lastItem && listLoading[lastType!]) &&
    (selectedTarget?.id !== lastRun.target.id || selectedTarget?.title !== lastRun.target.title ||
      (nextSessionLength ?? sessionLength) !== lastRun.sessionLength);

  /** Sets up the target and length only; Start stays with the user. */
  const repeatLastRun = () => {
    if (!lastRun) return;
    if (!lastAvailable) {
      askFirst({ kind: "repeat", sessionLength: lastRun.sessionLength });
      return;
    }
    const timer = useFocusTimerStore.getState();
    timer.selectTarget(lastRun.target);
    timer.setSessionLength(lastRun.sessionLength);
    // This button goes away; Start is enabled once the target is in.
    window.setTimeout(() => startRef.current?.focus());
  };

  const customDurationError = validateCustomDuration(customMinutes);
  const showCustomDurationError = customDurationTouched && customDurationError !== null;

  // What the presets show as selected: the queued next-run length while a run
  // is live, otherwise the active one.
  const chosenLength = nextSessionLength ?? sessionLength;
  const unappliedMinutes =
    customMinutes.trim() && customDurationError === null &&
    Number(customMinutes) * 60 !== chosenLength
      ? Number(customMinutes)
      : null;

  const applyCustomDuration = () => {
    setCustomDurationTouched(true);
    if (validateCustomDuration(customMinutes) !== null) {
      return;
    }
    applySessionLength(Number(customMinutes.trim()) * 60);
    setCustomMinutes("");
    setCustomDurationTouched(false);
  };

  const toggleGroup = (type: FocusEntityType) => {
    setCollapsedGroups((prev) => ({
      ...prev,
      [type]: !prev[type],
    }));
  };

  const togglePanel = (panel: CollapsiblePanel) => {
    setCollapsedPanels((prev) => ({
      ...prev,
      [panel]: !prev[panel],
    }));
  };

  const dismissOnboarding = () => {
    setShowOnboarding(false);
    if (typeof window !== "undefined") {
      window.localStorage.setItem("rq_focus_onboarding_dismissed", "true");
    }
  };

  const handleTargetSelection = requestTargetSelection;

  const resetRun = () => useFocusTimerStore.getState().resetRun();

  const requestReset = () => {
    const timer = useFocusTimerStore.getState();
    const live = timer.status === "running" || timer.status === "paused";
    if (live && timer.sessionLength > remainingSecondsForRun(timer)) {
      askFirst({ kind: "reset" });
      return;
    }
    resetRun();
  };

  const confirmPending = () => {
    setPending(null);
    if (followingRef.current) return;
    if (pending?.kind === "switch") applyTargetSelection(pending.target);
    else if (pending?.kind === "reset") resetRun();
    else if (pending?.kind === "start") startWith(pending.minutes * 60);
    else if (pending?.kind === "repeat") applySessionLength(pending.sessionLength);
    else if (pending?.kind === "finish" && !isFocusLeaseHeldByOtherTab()) completeSession(true);
  };

  const appliedMinutes = Math.floor(chosenLength / 60);
  const dialog =
    pending?.kind === "start"
      ? {
          title: "Which duration?",
          message: `You typed ${pending.minutes} minutes but have not applied it. The timer is set to ${appliedMinutes} minutes.`,
          confirmText: `Start ${pending.minutes} min`,
          cancelText: "Cancel",
          variant: "info" as const,
          supplementalAction: (
            <Button
              type="button"
              variant="outline"
              className="w-full"
              onClick={() => {
                setPending(null);
                startWith(chosenLength);
              }}
            >
              Start {appliedMinutes} min instead
            </Button>
          ),
        }
      : pending?.kind === "finish"
      ? {
          title: "Finish this session now?",
          message: `Records ${elapsedMinutes} min of focused time, not counting pauses. ${
            elapsedMinutes < FOCUS_MIN_SESSION_MINUTES
              ? `Under ${FOCUS_MIN_SESSION_MINUTES} minutes earns no completion XP.`
              : "It is eligible for completion XP."
          }`,
          confirmText: "Finish and record",
          variant: "info" as const,
        }
      : pending?.kind === "repeat"
      ? {
          title: "Target no longer available",
          message: `The last run's target is gone or completed. Set ${pending.sessionLength / 60} minutes and keep the current target?`,
          confirmText: `Set ${pending.sessionLength / 60} min`,
          cancelText: "Cancel",
          variant: "info" as const,
        }
      : pending?.kind === "reset"
      ? {
          title: "Discard this run?",
          message: `Resetting discards ${formatTime(elapsedSec)} of focused time. No session is recorded.`,
          confirmText: "Discard run",
        }
      : {
          title: "Switch focus target?",
          message: `Switching stops the current run${
            elapsedSec > 0 ? ` and discards ${formatTime(elapsedSec)} of elapsed work` : ""
          }. No session is recorded. The new target starts idle.`,
          confirmText: "Switch target",
        };

  const applySessionLength = (seconds: number) => {
    if (following) return;
    // A live run keeps its frozen length and deadline; the store queues the
    // choice for the next run. Reset applies it immediately.
    useFocusTimerStore.getState().setSessionLength(seconds);
  };

  const startRun = (seconds: number) => {
    const timerState = useFocusTimerStore.getState();
    if (following || !selectedTarget) return;
    if (isFocusLeaseHeldByOtherTab()) {
      toast.info("Another tab is running a Focus session. Take over there first.");
      return;
    }
    if (hasCompletedSession || timeLeft <= 0) {
      setTimeLeft(seconds);
    }
    warmupAudio();
    if (isNotificationEnabled) {
      requestNotificationPermission();
    }
    claimFocusLease(null);
    timerState.start({ selectedTarget, sessionLength: seconds });
    dismissOnboarding();
  };

  /** Start with the typed custom value, or keep the applied one; the field is spent either way. */
  const startWith = (seconds: number) => {
    setCustomMinutes("");
    setCustomDurationTouched(false);
    useFocusTimerStore.getState().setSessionLength(seconds);
    startRun(seconds);
  };

  const toggleTimer = () => {
    const timerState = useFocusTimerStore.getState();
    if (following) return;
    if (timerState.status !== "running" && isFocusLeaseHeldByOtherTab()) {
      toast.info("Another tab is running a Focus session. Take over there first.");
      return;
    }
    if (timerState.status === "running") {
      // Pause: capture deadline-derived remaining; the paused gap never counts.
      timerState.pause();
      return;
    }
    if (Date.now() < reloadStartQuietUntilRef.current) {
      return;
    }
    if (!selectedTarget) return;
    if (timerState.status === "paused") {
      // Continue: shift the deadline forward by the frozen remaining.
      warmupAudio();
      if (isNotificationEnabled) {
        requestNotificationPermission();
      }
      // Claim the clock before publishing so mirroring tabs see the owner.
      claimFocusLease(timerState.runId);
      timerState.resume();
      dismissOnboarding();
      return;
    }
    // A typed but unapplied custom duration is resolved before starting.
    if (unappliedMinutes !== null) {
      askFirst({ kind: "start", minutes: unappliedMinutes });
      return;
    }
    startRun(chosenLength);
  };

  const handleOpenInWorkspace = () => {
    if (!selectedTarget || selectedTarget.type === "freeform" || !selectedItem) {
      return;
    }

    if (selectedTarget.type === "note") {
      setSelectedNote(selectedItem as Note);
      navigateToView("notes", `/notes/${selectedTarget.id}`);
    } else if (selectedTarget.type === "paper") {
      setSelectedPaper(selectedItem as Paper);
      navigateToView("papers", `/papers/${selectedTarget.id}`);
    } else if (selectedTarget.type === "task") {
      navigateToView("tasks", `/tasks/${selectedTarget.id}`);
    } else {
      const _exhaustive: never = selectedTarget.type;
      return _exhaustive;
    }
  };

  const handleFreeformSubmit = () => {
    const title = freeformDraft.trim();
    if (!title) return;
    requestTargetSelection({ type: "freeform", id: "freeform", title });
  };

  // A list still loading, or one that failed, cannot say the item is gone.
  const targetUnavailable =
    selectedTarget !== null &&
    selectedTarget.type !== "freeform" &&
    !selectedItem &&
    !listLoading[selectedTarget.type] &&
    !listErrors[selectedTarget.type];

  const canStartFocus =
    sessionLength !== 0 &&
    (Boolean(selectedItem) || selectedTarget?.type === "freeform");

  const { startRef, chooseTarget } = useChooseTarget(canStartFocus, () =>
    setCollapsedGroups((prev) => ({ ...prev, task: false })),
  );

  const presets = [
    { label: "warm-up", minutes: 15, value: 15 * 60 },
    { label: "pomodoro", minutes: 25, value: 25 * 60 },
    { label: "deep work", minutes: 45, value: 45 * 60 },
    { label: "dive", minutes: 60, value: 60 * 60 },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6 lg:p-8">
      {/* Bridge guide pinned above the page content (renders once per view,
          owned here instead of an App-level wrapper). */}
      <PageHeader
        className="-mx-4 sm:-mx-6 lg:-mx-8"
        title={
          <span className="inline-flex flex-wrap items-center gap-3">
            <Target className="h-6 w-6 text-primary-500" aria-hidden="true" />
            Focus Studio
          </span>
        }
        description="Choose a target, set a timer, and mark the task done when you finish."
      />
      <FocusHistoryExport key={userId ?? "anonymous"} owner={userId} />

      <div className="grid min-w-0 gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-6">
          <Card className="min-w-0">
            <CardHeader className="space-y-0 border-b border-border-subtle p-4 sm:p-6">
              <div className="flex min-w-0 flex-wrap items-start justify-between gap-4">
                <div className="flex min-w-0 items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control border border-border-moderate bg-bg-elevated text-primary-500">
                    <Clock className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-small font-semibold text-text-secondary">
                      Current session
                    </p>
                    <p className="wrap-break-word text-body-lg font-semibold leading-snug text-text-primary">
                      {selectedTarget ? (
                        <>
                          {selectedTarget.type === "note" && "Note review · "}
                          {selectedTarget.type === "paper" && "Paper focus · "}
                          {selectedTarget.type === "task" && "Task sprint · "}
                          {selectedTarget.type === "freeform" && "Free focus · "}
                          {resolveFocusTitle(
                            selectedTarget,
                            selectedItem as Note | Paper | Task | null,
                          )}
                        </>
                      ) : (
                        "Select a focus target"
                      )}
                    </p>
                  </div>
                </div>
                {hasCompletedSession && (
                  <Badge variant="success">
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                    Session complete
                  </Badge>
                )}
              </div>
            </CardHeader>

            <CardContent className="space-y-6 px-4 py-4 sm:p-6">
              <div className="flex flex-col items-center gap-4 sm:gap-6">
                <div className="w-full rounded-control border border-border-subtle bg-bg-elevated bg-[repeating-linear-gradient(to_right,var(--border-subtle)_0_1px,transparent_1px_8px),repeating-linear-gradient(to_bottom,var(--border-subtle)_0_1px,transparent_1px_8px)] px-4 py-4 text-center sm:px-8 sm:py-8">
                  <div className="font-mono text-hero font-bold leading-none tabular-nums text-text-primary">
                    {subdued ? `${Math.ceil(effectiveTimeLeft / 60)} min` : formatTime(effectiveTimeLeft)}
                  </div>

                  <p className="mt-4 font-mono text-caption tabular-nums tracking-[0.14em] text-text-secondary">
                    SESSION {String(sessionOrdinal).padStart(2, "0")} ·{" "}
                    {durationMinutes} MIN ·{" "}
                    {selectedTarget ? selectedTarget.type.toUpperCase() : "FOCUS"}
                  </p>
                  {dailyGoalMin !== null && (
                    <p className="mt-1 text-caption text-text-secondary">
                      {dailyGoalLabel(dailyGoalMin, Math.floor(todaySec / 60))}
                    </p>
                  )}

                  <div className="mt-4 w-full space-y-2 sm:mt-6">
                    <div className="flex items-center justify-between gap-4 text-caption text-text-secondary">
                      <span>Time remaining</span>
                      <span className="font-mono tabular-nums">
                        {!subdued
                          ? `${Math.round(progress * 100)}% complete`
                          : storeDeadlineMs !== null
                            ? `Ends at ${new Date(storeDeadlineMs).toLocaleTimeString([], { timeStyle: "short" })}`
                            : "Paused"}
                      </span>
                    </div>
                    <div
                      className="h-3 w-full overflow-hidden rounded-full border border-border-subtle bg-bg-elevated"
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.min(
                        100,
                        Math.max(0, Math.round(progress * 100)),
                      )}
                      aria-label="Focus session progress"
                    >
                      <div
                        className={`h-full ${
                          hasCompletedSession ? "bg-success" : "bg-primary-500"
                        }`}
                        style={{
                          width: `${Math.min(100, Math.max(0, progress * 100))}%`,
                        }}
                      />
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Button
                    ref={startRef}
                    type="button"
                    size="lg"
                    onClick={toggleTimer}
                    // A live run must always be pausable, even if its target was
                    // deleted or evicted; only starting/continuing needs a target.
                    disabled={following || (!isRunning && !canStartFocus)}
                    aria-describedby={!selectedTarget ? "focus-start-hint" : undefined}
                  >
                    {isRunning ? (
                      <Pause className="h-5 w-5" aria-hidden="true" />
                    ) : (
                      <Play className="h-5 w-5" aria-hidden="true" />
                    )}
                    {following
                      ? "Running in another tab"
                      : isRunning
                        ? "Pause"
                        : isPaused
                          ? "Continue"
                          : "Start focus"}
                  </Button>
                  {!selectedTarget && (
                    <Button
                      type="button"
                      variant="outline"
                      size="lg"
                      className="xl:hidden"
                      onClick={chooseTarget}
                    >
                      <Target className="h-4 w-4" aria-hidden="true" /> Choose target
                    </Button>
                  )}
                  {isLive && (
                    <Button
                      type="button"
                      variant="outline"
                      size="lg"
                      disabled={following || elapsedSec < FOCUS_MIN_LOG_SECONDS}
                      title={elapsedSec < FOCUS_MIN_LOG_SECONDS ? "Available after 1 minute" : undefined}
                      onClick={() => askFirst({ kind: "finish" })}
                    >
                      <Flag className="h-4 w-4" aria-hidden="true" /> Finish early
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    disabled={following}
                    ref={resetButton}
                    onClick={requestReset}
                  >
                    <RotateCcw className="h-4 w-4" aria-hidden="true" /> Reset
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="lg"
                    aria-expanded={showOnboarding}
                    aria-controls="focus-tips"
                    onClick={showOnboarding ? dismissOnboarding : () => setShowOnboarding(true)}
                  >
                    <Info className="h-4 w-4" aria-hidden="true" /> Tips
                  </Button>
                </div>
                <FocusStatusAnnouncer status={timerStatus} />
                {isPaused && pausedAtMs !== null && (
                  <p className="text-center text-small text-text-secondary">
                    Paused at {formatPausedAt(pausedAtMs)}. Press Continue to resume.
                  </p>
                )}
                {following && (
                  <div
                    role="status"
                    className="flex w-full flex-wrap items-center justify-between gap-3 rounded-control border border-border-moderate bg-bg-elevated p-3 text-small text-text-secondary"
                  >
                    <span>
                      This session is running in another tab. You are following it
                      read-only, so it can only be completed and recorded once.
                    </span>
                    <Button type="button" variant="outline" size="sm" onClick={takeOver}>
                      Take over here
                    </Button>
                  </div>
                )}
                {targetUnavailable && (
                  <p
                    role="status"
                    className="w-full rounded-control border border-border-moderate bg-bg-elevated p-3 text-center text-small text-text-secondary"
                  >
                    This focus target is no longer available.
                    {isRunning
                      ? " You can still pause the timer; pick another target or reset to continue."
                      : " Pick another target or reset to continue."}
                  </p>
                )}
                {!selectedTarget && (
                  <p id="focus-start-hint" className="text-center text-small text-text-secondary">
                    Select a target from Today or the library, or enter a freeform intention.
                  </p>
                )}
                <p id="focus-tips" hidden={!showOnboarding} className="w-full rounded-control bg-bg-elevated p-3 text-small text-text-secondary">
                  Pick one thing to work on. Use a preset or set your own duration.
                  Open the target in your workspace to take notes. Sessions of{" "}
                  {FOCUS_MIN_SESSION_MINUTES} minutes or more can earn XP. The timer
                  keeps counting when you switch tabs or views. Reloading or reopening
                  the page pauses the run: time up to then counts, and nothing more
                  until you press Continue.
                </p>

                {canRepeat && (
                  <Button
                    type="button"
                    variant="link"
                    className="h-auto min-h-11 whitespace-normal wrap-break-word"
                    onClick={repeatLastRun}
                  >
                    Repeat last: {lastAvailable
                      ? resolveFocusTitle(lastRun.target, lastItem)
                      : "unavailable target"} · {lastRun.sessionLength / 60} min
                  </Button>
                )}

                <div
                  className="grid w-full gap-2 sm:grid-cols-2"
                  role="group"
                  aria-label="Session length presets"
                >
                  {presets.map((preset) => (
                    <Button
                      key={preset.value}
                      type="button"
                      variant={
                        chosenLength === preset.value ? "default" : "outline"
                      }
                      size="sm"
                      disabled={following}
                      onClick={() => applySessionLength(preset.value)}
                      aria-pressed={chosenLength === preset.value}
                      className="h-auto min-h-11 justify-start"
                    >
                      <span className="font-mono tabular-nums">
                        {preset.minutes} min
                      </span>
                      <span>{preset.label}</span>
                      {preset.minutes < FOCUS_MIN_SESSION_MINUTES && <span>· no XP</span>}
                    </Button>
                  ))}
                </div>

                <p className="w-full text-center text-small text-text-secondary">
                  {chosenLength < FOCUS_MIN_SESSION_MINUTES * 60
                    ? `Runs under ${FOCUS_MIN_SESSION_MINUTES} minutes are recorded but earn no completion XP.`
                    : `Runs of ${FOCUS_MIN_SESSION_MINUTES}+ minutes are eligible for completion XP, up to ${FOCUS_XP_DAILY_CAP} XP a day.`}
                </p>

                {nextSessionLength !== null && (
                  <p role="status" className="w-full text-center text-small text-text-secondary">
                    Next run: {Math.floor(nextSessionLength / 60)} min. The {isLive ? "current" : "finished"}{" "}
                    {durationMinutes}-minute run is unchanged; Reset applies the new length now.
                  </p>
                )}

                <form
                  className="flex w-full flex-col gap-3 rounded-control border border-border-moderate bg-bg-elevated p-4 sm:flex-row sm:items-end"
                  onSubmit={(event) => {
                    event.preventDefault();
                    applyCustomDuration();
                  }}
                  aria-labelledby="custom-duration-label"
                >
                  <div className="min-w-0 flex-1">
                    <label
                      id="custom-duration-label"
                      htmlFor="custom-duration-input"
                      className="text-caption font-medium text-text-secondary"
                    >
                      Custom duration
                    </label>
                    <Input
                      id="custom-duration-input"
                      value={customMinutes}
                      onChange={(event) => {
                        setCustomMinutes(event.target.value);
                        setCustomDurationTouched(true);
                      }}
                      placeholder="e.g. 35"
                      inputMode="numeric"
                      aria-invalid={showCustomDurationError}
                      aria-describedby={
                        showCustomDurationError
                          ? "custom-duration-hint custom-duration-error"
                          : "custom-duration-hint"
                      }
                      className="mt-1 font-mono tabular-nums"
                    />
                    {unappliedMinutes !== null && !isLive && (
                      <p role="status" className="mt-1 text-caption text-text-secondary">
                        {unappliedMinutes} min typed, not applied yet. Timer: {appliedMinutes} min.
                      </p>
                    )}
                    {showCustomDurationError && (
                      <p
                        id="custom-duration-error"
                        role="alert"
                        className="mt-1 text-caption text-destructive"
                      >
                        {customDurationError}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-3 text-small text-text-tertiary sm:justify-end">
                    <span id="custom-duration-hint">
                      whole minutes, {MIN_CUSTOM_MINUTES}–{MAX_CUSTOM_MINUTES}
                    </span>
                    <Button type="submit" size="sm" disabled={!customMinutes.trim() || following}>
                      Apply
                    </Button>
                  </div>
                </form>

                <details className="w-full border-t border-border-subtle pt-2 text-center">
                  <summary className="min-h-11 cursor-pointer content-center rounded-sm text-small font-semibold text-text-secondary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus">
                    Timer preferences
                  </summary>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                    <Button
                      type="button"
                      variant={isSoundEnabled ? "secondary" : "ghost"}
                      aria-pressed={isSoundEnabled}
                      onClick={() => setIsSoundEnabled(!isSoundEnabled)}
                      title={isSoundEnabled ? "Sound enabled" : "Sound disabled"}
                    >
                      {isSoundEnabled ? (
                        <Volume2 aria-hidden="true" />
                      ) : (
                        <VolumeX aria-hidden="true" />
                      )}
                      {isSoundEnabled ? "Sound on" : "Sound off"}
                    </Button>

                    <Button
                      type="button"
                      variant={isNotificationEnabled ? "secondary" : "ghost"}
                      aria-pressed={isNotificationEnabled}
                      onClick={() =>
                        setIsNotificationEnabled(!isNotificationEnabled)
                      }
                      title={
                        isNotificationEnabled
                          ? "Notifications enabled"
                          : "Notifications disabled"
                      }
                    >
                      {isNotificationEnabled ? (
                        <Bell aria-hidden="true" />
                      ) : (
                        <BellOff aria-hidden="true" />
                      )}
                      {isNotificationEnabled ? "Notifications on" : "Notifications off"}
                    </Button>

                    {isNotificationEnabled && (
                      <Button
                        type="button"
                        variant={hideTitle ? "secondary" : "ghost"}
                        aria-pressed={hideTitle}
                        onClick={() => useFocusTimerStore.setState({ hideNotificationTitle: !hideTitle })}
                      >
                        {hideTitle ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                        Hide title in alerts
                      </Button>
                    )}

                    <Button
                      type="button"
                      variant={hideSeconds ? "secondary" : "ghost"}
                      aria-pressed={hideSeconds}
                      onClick={() => useFocusTimerStore.setState({ hideSeconds: !hideSeconds })}
                    >
                      <Clock aria-hidden="true" /> Hide seconds
                    </Button>

                    <label className="flex w-full items-center justify-center gap-2 text-small text-text-secondary">
                      Daily target (minutes)
                      <Input
                        type="number"
                        min={1}
                        max={1440}
                        value={dailyGoalMin ?? ""}
                        onChange={(event) => {
                          const minutes = Math.min(1440, Math.floor(Number(event.target.value)));
                          useFocusTimerStore.setState({ dailyGoalMin: minutes > 0 ? minutes : null });
                        }}
                        placeholder="none"
                        className="w-24 font-mono tabular-nums"
                      />
                    </label>
                  </div>
                </details>
              </div>

              <p role="status" className="empty:sr-only text-small text-text-secondary">
                {recordingLabel}
              </p>
              {(recording?.status === "unconfirmed" || recording?.status === "retrying") && (
                <Button type="button" variant="outline" aria-disabled={recording.status === "retrying"}
                  onClick={({ currentTarget }) => void saveFocusRecording(recording, () => {
                    if (document.activeElement === currentTarget) resetButton.current?.focus();
                  })}>
                  Retry saving session
                </Button>
              )}
              {hasCompletedSession && (
                <div className="flex w-full flex-wrap items-center justify-between gap-4 border-t-2 border-success pt-3">
                  <span className="text-caption font-semibold uppercase tracking-[0.14em] text-success">
                    Colophon
                  </span>
                  <span className="font-mono text-caption font-semibold tabular-nums text-success">
                    {Math.floor(receiptSec / 60)} MIN
                    {receiptSec < sessionLength && ` of ${durationMinutes}`} ·{" "}
                    {receiptXpLabel(Math.floor(receiptSec / 60), runXp)}
                  </span>
                  {selectedTarget?.type === "task" &&
                    ((selectedItem as Task | null)?.completed ? (
                      <span className="flex items-center gap-2">
                        <Badge variant="success">Task completed</Badge>
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => {
                            void completeTask(selectedTarget.id);
                          }}
                        >
                          Reopen task
                        </Button>
                      </span>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                          void markTaskDone(selectedTarget.id);
                        }}
                      >
                        Mark task done?
                      </Button>
                    ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="min-w-0">
            <CardHeader className="space-y-0 p-4 sm:p-6">
              <div className="flex min-w-0 flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-small font-semibold text-text-secondary">
                    Focus target
                  </p>
                  <h2 className="mt-2 wrap-break-word font-serif text-subtitle font-semibold leading-tight text-text-primary">
                    {resolveFocusTitle(
                      selectedTarget,
                      selectedItem as Note | Paper | Task | null,
                    )}
                  </h2>
                </div>
                {selectedTarget && (
                  <div className="flex items-center gap-2">
                    <Badge variant="neutral">
                      {selectedTarget.type === "note" && "Note"}
                      {selectedTarget.type === "paper" && "Paper"}
                      {selectedTarget.type === "task" && "Task"}
                      {selectedTarget.type === "freeform" && "Free"}
                    </Badge>
                    {/* Idle only: a live run or a receipt is never dropped by clearing. */}
                    {timerStatus === "idle" && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          useFocusTimerStore.getState().selectTarget(null);
                          resetButton.current?.focus();
                        }}
                      >
                        Clear target
                      </Button>
                    )}
                  </div>
                )}
              </div>
            </CardHeader>

            <CardContent className="space-y-4 px-4 pb-4 pt-0 sm:px-6 sm:pb-6">
              {selectedItem || selectedTarget?.type === "freeform" ? (
                <>
                  <div className="max-h-56 overflow-y-auto wrap-break-word whitespace-pre-line rounded-control border border-border-moderate bg-bg-elevated p-4 text-body text-text-secondary">
                    {selectedTarget?.type === "note" &&
                      extractNotePreview(selectedItem as Note)}
                    {selectedTarget?.type === "paper" &&
                      extractPaperPreview(selectedItem as Paper)}
                    {selectedTarget?.type === "task" &&
                      extractTaskPreview(selectedItem as Task)}
                    {selectedTarget?.type === "freeform" &&
                      "No linked note, paper, or task. Focus on this intention, then capture what you finish."}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="text-caption text-text-tertiary">
                      {selectedTarget?.type === "paper" &&
                        (selectedItem as Paper).status}
                      {selectedTarget?.type === "task" &&
                        formatDueCaption((selectedItem as Task).due_date)}
                    </div>
                    <Button
                      type="button"
                      onClick={handleOpenInWorkspace}
                      disabled={selectedTarget?.type === "freeform"}
                    >
                      Open in workspace
                    </Button>
                  </div>
                </>
              ) : (
                <div
                  className="rounded-control border border-dashed border-border-strong bg-bg-elevated p-4 text-body text-text-secondary"
                  role="status"
                  aria-live="polite"
                >
                  Select a Today item, a library entity, or type a freeform
                  intention to start.
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <ConfirmDialog
          isOpen={pending !== null}
          onClose={() => setPending(null)}
          onConfirm={confirmPending}
          cancelText="Keep working"
          variant="warning"
          {...dialog}
          // The control that asked may be gone or disabled by the time it closes.
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const opener = dialogOpener.current;
            (opener?.isConnected && !opener.matches(":disabled") ? opener : resetButton.current)?.focus();
          }}
        />

        <FocusTargetAside
          loading={listLoading}
          errors={listErrors}
          quickTargets={quickTargets}
          selectedTarget={selectedTarget}
          handleTargetSelection={handleTargetSelection}
          collapsedGroups={collapsedGroups}
          toggleGroup={toggleGroup}
          collapsedPanels={collapsedPanels}
          togglePanel={togglePanel}
          focusInsights={focusInsights}
          query={query}
          onQueryChange={setQuery}
          freeformDraft={freeformDraft}
          onFreeformDraftChange={setFreeformDraft}
          onFreeformSubmit={handleFreeformSubmit}
        />
      </div>
    </div>
  );
}
