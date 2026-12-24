import { persistPausedFocusSession, saveFocusSession } from "./focusLegacyFixtures";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, fireEvent } from "@testing-library/react";
import { StrictMode } from "react";
import { FocusWorkspace } from "../../components/focus/FocusWorkspace";
import { useAppStore } from "../../store/appStore";
import { useShellStore } from "../../store/shellStore";
import { useTodayPlanStore } from "../../store/todayPlanStore";
import { claimFocusLease } from "../../components/focus/focusTabLease";
import {
  ensureFocusSessionGuardAttached,
  useFocusHydrateEpoch,
} from "../../components/focus/focusSessionGuard";

const { supabaseUpsert, completeTaskMock, markTaskDoneMock, taskDueFixture, taskLoad } = vi.hoisted(() => ({
  taskLoad: { loading: false },
  supabaseUpsert: vi.fn().mockResolvedValue({ error: null }),
  completeTaskMock: vi.fn().mockResolvedValue(true),
  markTaskDoneMock: vi.fn().mockResolvedValue(true),
  taskDueFixture: { due_date: "2026-09-28", completed: false },
}));

vi.mock("../../lib/supabase", () => ({
  supabase: {
    from: () => ({
      upsert: supabaseUpsert,
    }),
  },
}));
import { awardXP, notifyGamificationResult } from "../../utils/gamification";
import { toast } from "sonner";
import {
  playTimerCompleteSound,
  showTimerCompleteNotification,
  requestNotificationPermission,
  warmupAudio,
} from "../../utils/alerts";
import {
  prepareFocusTimerStorageForNewDocument,
  legacyImportForStore,
  loadStoredFocusSession,
  FOCUS_SESSION_STORAGE_KEY,
} from "../../components/focus/focusUtils";
import {
  FOCUS_TIMER_STORAGE_KEY,
  initialFocusTimerData,
  useFocusTimerStore,
} from "../../store/focusTimerStore";

// Mock alerts
vi.mock("../../utils/alerts", () => ({
  playTimerCompleteSound: vi.fn(),
  showTimerCompleteNotification: vi.fn(),
  requestNotificationPermission: vi.fn(),
  warmupAudio: vi.fn(),
}));

// Mock hooks
vi.mock("../../hooks/useNotes", () => ({
  useNotes: () => ({
    notes: [
      {
        id: "note-1",
        title: "My Note",
        markdown_body: "Content",
        updated_at: new Date().toISOString(),
      },
    ],
    loading: false,
  }),
}));
vi.mock("../../hooks/usePapers", () => ({
  usePapers: () => ({ papers: [], loading: false }),
}));
vi.mock("../../hooks/useTasks", () => ({
  useTasks: () => ({
    tasks: taskLoad.loading
      ? []
      : [
          {
            id: "task-1",
            title: "Gym",
            completed: taskDueFixture.completed,
            due_date: taskDueFixture.due_date,
          },
        ],
    loading: taskLoad.loading,
    completeTask: completeTaskMock,
    markTaskDone: markTaskDoneMock,
  }),
}));
vi.mock("../../store/appStore", () => ({
  useAppStore: vi.fn(),
}));
vi.mock("../../utils/gamification", () => ({
  XP_REWARDS: { FOCUS_SESSION_MINUTE: 2 },
  FOCUS_MIN_SESSION_MINUTES: 25,
  FOCUS_XP_DAILY_CAP: 240,
  // Mirror of the real client gate (sessions below 25 min earn 0 XP).
  xpForFocusSession: (durationMinutes: number) =>
    Number.isFinite(durationMinutes) && durationMinutes >= 25
      ? Math.floor(durationMinutes) * 2
      : 0,
  awardXP: vi.fn().mockResolvedValue(null),
  notifyGamificationResult: vi.fn(),
}));
vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    info: vi.fn(),
  },
}));

// Mock UI components
vi.mock("../../components/ui/Skeleton", () => ({
  ListSkeleton: () => <div data-testid="list-skeleton" />,
  Skeleton: () => <div data-testid="skeleton" />,
}));

describe("FocusWorkspace", () => {
  const userId = "user-123";
  let navigationTypeSpy: ReturnType<typeof vi.spyOn> | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    taskDueFixture.due_date = "2026-09-28";
    taskDueFixture.completed = false;
    taskLoad.loading = false;
    // The recording store only accepts a receipt for the signed-in shell user.
    useShellStore.setState({ user: { id: userId } as never });
    window.localStorage.clear();
    // The live timer store is a module singleton: reset it so each test
    // starts from a clean slate (localStorage.clear alone cannot).
    useFocusTimerStore.setState({ ...initialFocusTimerData });
    window.localStorage.removeItem(FOCUS_TIMER_STORAGE_KEY);

    const storeMock = (selector: any) => {
      return vi.fn();
    };
    (useAppStore as any).mockImplementation(storeMock);
    (useAppStore as any).getState = () => ({
      focusSessionSecondsToday: 0,
      setFocusSessionSecondsToday: vi.fn(),
      setSelectedNote: vi.fn(),
      setSelectedPaper: vi.fn(),
      setCurrentView: vi.fn(),
    });
  });

  afterEach(() => {
    useShellStore.setState({ user: null });
    navigationTypeSpy?.mockRestore();
    navigationTypeSpy = undefined;
    vi.useRealTimers();
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => false,
    });
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "visible",
    });
  });

  it("fresh Focus is empty until a target is picked", () => {
    render(<FocusWorkspace userId={userId} />);
    expect(
      screen.getByRole("heading", { name: "Focus Studio", level: 1 }),
    ).toBeInTheDocument();
    expect(screen.getByText("Select a focus target")).toBeInTheDocument();
    expect(screen.getByText("25:00")).toBeInTheDocument();
    const startButton = screen.getByRole("button", { name: /Start focus/i });
    expect(startButton).toBeDisabled();
    expect(
      screen.queryByRole("button", { name: /^Continue$/i }),
    ).not.toBeInTheDocument();
    expect(window.localStorage.getItem(FOCUS_SESSION_STORAGE_KEY)).toBeNull();
    expect(startButton).toHaveAccessibleDescription(
      "Select a target from Today or the library, or enter a freeform intention.",
    );

    fireEvent.click(screen.getByText("My Note"));
    expect(screen.getByRole("button", { name: /Start focus/i })).not.toBeDisabled();
  });

  it("visibility hide without a stored session stays Start-only, not Continue", async () => {
    render(<FocusWorkspace userId={userId} />);
    fireEvent.click(screen.getByText("My Note"));
    expect(screen.getByRole("button", { name: /Start focus/i })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^Continue$/i }),
    ).not.toBeInTheDocument();

    await act(async () => {
      dispatchVisibility(true);
    });

    expect(screen.getByRole("button", { name: /Start focus/i })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^Continue$/i }),
    ).not.toBeInTheDocument();
    expect(window.localStorage.getItem(FOCUS_SESSION_STORAGE_KEY)).toBeNull();
  });

  it("cold remount with no stored rq_focus_session lands Start-only", () => {
    expect(window.localStorage.getItem(FOCUS_SESSION_STORAGE_KEY)).toBeNull();
    const { unmount } = render(<FocusWorkspace userId={userId} />);
    fireEvent.click(screen.getByText("My Note"));
    expect(screen.getByRole("button", { name: /Start focus/i })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^Continue$/i }),
    ).not.toBeInTheDocument();

    unmount();
    const view = render(<FocusWorkspace userId={userId} />);
    expect(view.getByRole("button", { name: /Start focus/i })).toBeInTheDocument();
    expect(
      view.queryByRole("button", { name: /^Continue$/i }),
    ).not.toBeInTheDocument();
    expect(window.localStorage.getItem(FOCUS_SESSION_STORAGE_KEY)).toBeNull();
  });

  it("Reset then visibility hide stays Start-only, not Continue", async () => {
    render(<FocusWorkspace userId={userId} />);
    fireEvent.click(screen.getByText("My Note"));
    fireEvent.click(screen.getByText("Start focus"));
    expect(screen.getByRole("button", { name: /^Pause$/i })).toBeInTheDocument();
    fireEvent.click(screen.getByText("Reset"));
    expect(screen.getByRole("button", { name: /Start focus/i })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^Continue$/i }),
    ).not.toBeInTheDocument();

    await act(async () => {
      dispatchVisibility(true);
    });

    expect(screen.getByRole("button", { name: /Start focus/i })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^Continue$/i }),
    ).not.toBeInTheDocument();
    expect(window.localStorage.getItem(FOCUS_SESSION_STORAGE_KEY)).toBeNull();
  });

  it("awards XP upon session completion", async () => {
    render(<FocusWorkspace userId={userId} />);

    // Select the note from "Notes" suggestion group
    // The component renders an accordion for Notes.
    // It's likely collapsed or expanded.
    // The code says: collapsedGroups initial state { note: false } -> Expanded.

    // Find the note button and click it
    const noteButton = screen.getByText("My Note");
    fireEvent.click(noteButton);

    // Now "Start focus" should be enabled.
    const startButton = screen.getByText("Start focus");
    expect(startButton).not.toBeDisabled();

    // Set a custom duration to 1 minute for faster testing?
    // Actually, we use fake timers so duration doesn't matter for speed,
    // but calculation depends on it. Default is 25 min.

    // Click start
    fireEvent.click(startButton);

    // Advance timers by 25 minutes (plus a buffer)
    await act(async () => {
      vi.advanceTimersByTime(25 * 60 * 1000 + 1000);
    });

    // Expect awardXP to be called
    expect(awardXP).toHaveBeenCalledWith(userId, 50, "complete_focus_session", expect.objectContaining({
      durationMinutes: 25,
    })); // 25 min * 2 XP/min = 50 XP

    // Expect toast to be shown; the "+N XP" toast is notifyGamificationResult's
    expect(toast.success).toHaveBeenCalledWith(
      "Focus session complete!",
      expect.objectContaining({
        description: expect.stringContaining("25 minutes"),
      }),
    );

    // notifyGamificationResult is the single XP announcement (no skipXpToast)
    expect(notifyGamificationResult).toHaveBeenCalledWith(null);
  });

  it("triggers sound and notification when timer completes", async () => {
    render(<FocusWorkspace userId={userId} />);

    // Select note
    const noteButton = screen.getByText("My Note");
    fireEvent.click(noteButton);

    // Start focus
    const startButton = screen.getByText("Start focus");
    fireEvent.click(startButton);

    // Expect warmup and permission request
    expect(warmupAudio).toHaveBeenCalled();
    expect(requestNotificationPermission).toHaveBeenCalled();

    // Fast forward timer
    await act(async () => {
      vi.advanceTimersByTime(25 * 60 * 1000 + 1000);
    });

    // Expect sound and notification
    expect(playTimerCompleteSound).toHaveBeenCalledOnce();
    expect(showTimerCompleteNotification).toHaveBeenCalledOnce();
    expect(vi.mocked(playTimerCompleteSound).mock.invocationCallOrder[0])
      .toBeLessThan(vi.mocked(showTimerCompleteNotification).mock.invocationCallOrder[0]);
    expect(showTimerCompleteNotification).toHaveBeenCalledWith(
      "Focus session complete!",
      expect.objectContaining({ body: expect.stringContaining("My Note") }),
    );

    await act(async () => {
      vi.advanceTimersByTime(60 * 1000);
    });
    expect(playTimerCompleteSound).toHaveBeenCalledOnce();
    expect(showTimerCompleteNotification).toHaveBeenCalledOnce();
  });

  it("keeps the target title out of the notification only while asked to", async () => {
    render(<FocusWorkspace userId={userId} />);
    fireEvent.click(screen.getByText("My Note"));
    const toggle = screen.getByRole("button", { name: "Hide title in alerts" });
    const finishRun = async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start focus" }));
      await act(async () => {
        vi.advanceTimersByTime(25 * 60 * 1000 + 1000);
      });
      return JSON.stringify(vi.mocked(showTimerCompleteNotification).mock.lastCall);
    };

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(window.localStorage.getItem(FOCUS_TIMER_STORAGE_KEY)).toContain('"hideNotificationTitle":true');
    expect(await finishRun()).not.toContain("My Note");

    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(await finishRun()).toContain("My Note");
  });

  it("gives one in-app finish signal with no sound, notification or XP", async () => {
    render(<FocusWorkspace userId={userId} />);
    fireEvent.click(screen.getByText("My Note"));
    fireEvent.click(screen.getByRole("button", { name: "Sound on" }));
    fireEvent.click(screen.getByRole("button", { name: "Notifications on" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Custom duration" }), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    fireEvent.click(screen.getByRole("button", { name: "Start focus" }));
    await act(async () => {
      vi.advanceTimersByTime(3 * 60 * 1000);
    });

    expect(playTimerCompleteSound).not.toHaveBeenCalled();
    expect(showTimerCompleteNotification).not.toHaveBeenCalled();
    expect(awardXP).not.toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledExactlyOnceWith(
      "Focus session complete!",
      { description: "You completed 1 minute of focus.", duration: 8000 },
    );
    expect(supabaseUpsert).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ duration_seconds: 60 }),
      expect.anything(),
    );
    expect(screen.getByText("Session recorded")).toBeInTheDocument();
  });

  it("announces pause and resume, but not ticks or a second completion", async () => {
    render(<FocusWorkspace userId={userId} />);
    fireEvent.click(screen.getByText("My Note"));
    const spoken = () =>
      screen.queryAllByRole("status").map((node) => node.textContent).join("|");
    const run = (seconds: number) =>
      act(async () => {
        vi.advanceTimersByTime(seconds * 1000);
      });
    fireEvent.click(screen.getByRole("button", { name: "Start focus" }));
    await run(3);
    expect(spoken()).not.toMatch(/\d\d:\d\d|Focus session/);
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(spoken()).toContain("Focus session paused");
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(spoken()).toContain("Focus session resumed");
    await run(25 * 60);
    // The toast is the completion announcement; no live region repeats it.
    expect(spoken()).not.toMatch(/Focus session/);
    expect(toast.success).toHaveBeenCalledOnce();
  });

  it("remount mid-session resumes the live countdown from the deadline", async () => {
    const { unmount } = render(<FocusWorkspace userId={userId} />);
    fireEvent.click(screen.getByText("My Note"));
    fireEvent.click(screen.getByText("Start focus"));

    await act(async () => {
      vi.advanceTimersByTime(5 * 60 * 1000);
    });
    expect(screen.getByText("20:00")).toBeInTheDocument();

    unmount();

    // Time away counts down against the deadline (25:00 - 5:00 live - 2:00
    // away = 18:00), it is not frozen or reset.
    await act(async () => {
      vi.advanceTimersByTime(2 * 60 * 1000);
    });

    const view = render(<FocusWorkspace userId={userId} />);
    expect(view.getByText("18:00")).toBeInTheDocument();
    expect(view.getByRole("button", { name: /^Pause$/i })).toBeInTheDocument();
    expect(
      view.queryByRole("button", { name: /^Continue$/i }),
    ).not.toBeInTheDocument();

    const stored = JSON.parse(
      window.localStorage.getItem(FOCUS_TIMER_STORAGE_KEY)!,
    ).state;
    expect(stored.status).toBe("running");
    expect(stored.deadlineMs).toBeGreaterThan(Date.now());

    await act(async () => {
      vi.advanceTimersByTime(60 * 1000);
    });
    expect(view.getByText("17:00")).toBeInTheDocument();
  });

  function dispatchPageHide() {
    window.dispatchEvent(new Event("pagehide"));
  }

  function dispatchPageShow(persisted: boolean) {
    const event = new Event("pageshow");
    Object.defineProperty(event, "persisted", {
      configurable: true,
      value: persisted,
    });
    window.dispatchEvent(event);
  }

  function dispatchReplaceNavigate() {
    if (!(window as Window & { navigation?: EventTarget }).navigation) {
      Object.defineProperty(window, "navigation", {
        configurable: true,
        value: new EventTarget(),
      });
    }
    ensureFocusSessionGuardAttached();
    const event = new Event("navigate");
    Object.defineProperty(event, "navigationType", {
      configurable: true,
      value: "replace",
    });
    Object.defineProperty(event, "destination", {
      configurable: true,
      value: { url: window.location.href },
    });
    (
      window as Window & { navigation: EventTarget }
    ).navigation.dispatchEvent(event);
  }

  function dispatchVisibility(hidden: boolean) {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => hidden,
    });
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => (hidden ? "hidden" : "visible"),
    });
    document.dispatchEvent(new Event("visibilitychange"));
  }

  it("logs and awards once when the tab returns after an expired deadline", async () => {
    render(<FocusWorkspace userId={userId} />);
    fireEvent.click(screen.getByText("My Note"));
    fireEvent.click(screen.getByText("Start focus"));

    await act(async () => {
      dispatchVisibility(true);
      vi.setSystemTime(Date.now() + 25 * 60 * 1000);
      dispatchVisibility(false);
      vi.advanceTimersByTime(500);
    });

    expect(screen.getByText("Session complete")).toBeInTheDocument();
    expect(awardXP).toHaveBeenCalledTimes(1);
    expect(supabaseUpsert).toHaveBeenCalledTimes(1);
  });

  it("persists the live run only in the current timer key", async () => {
    render(<FocusWorkspace userId={userId} />);
    fireEvent.click(screen.getByText("My Note"));
    fireEvent.click(screen.getByText("Start focus"));
    expect(screen.getByRole("button", { name: /^Pause$/i })).toBeInTheDocument();

    // Deadline-derived countdown: the live snapshot carries the deadline so
    // any remount can resume instead of freezing.
    const stored = JSON.parse(
      window.localStorage.getItem(FOCUS_TIMER_STORAGE_KEY)!,
    ).state;
    expect(window.localStorage.getItem(FOCUS_SESSION_STORAGE_KEY)).toBeNull();
    expect(stored.status).toBe("running");
    expect(stored.selectedTarget).toEqual({ type: "note", id: "note-1" });
    expect(stored.startedAtMs).not.toBeNull();
    expect(stored.deadlineMs).toBe(stored.startedAtMs + 25 * 60 * 1000);
  });

  it("rehydrating a live in-document snapshot resumes from the deadline", async () => {
    // Crash-style snapshot WITH a deadline: the 2 minutes since start count
    // down (25:00 - 2:00 = 23:00) and the run resumes live, not Continue.
    const startedAt = Date.now() - 2 * 60 * 1000;
    saveFocusSession({
      version: 1,
      selectedTarget: { type: "note", id: "note-1" },
      sessionLength: 25 * 60,
      isRunning: true,
      startedAt,
      deadline: startedAt + 25 * 60 * 1000,
      timeLeft: 25 * 60,
      hasCompletedSession: false,
      sessionCount: 1,
    });
    const live = legacyImportForStore(loadStoredFocusSession())!;
    seedPersistedTimer({ ...live, endsAt: live.deadlineMs });
    window.localStorage.removeItem(FOCUS_SESSION_STORAGE_KEY);
    rehydrateFocusTimerStoreFromStorage();

    const view = render(<FocusWorkspace userId={userId} />);
    expect(view.getByText("23:00")).toBeInTheDocument();
    expect(view.getByRole("button", { name: /^Pause$/i })).toBeInTheDocument();
    expect(
      view.queryByRole("button", { name: /^Continue$/i }),
    ).not.toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(60 * 1000);
    });
    expect(view.getByText("22:00")).toBeInTheDocument();
  });

  it("rehydrating a live snapshot with a reconstructed deadline keeps counting", async () => {
    // A hard refresh remounts React and hydrates from rq_focus_session.
    // startedAt is 2 minutes ago, so the reconstructed deadline
    // (startedAt + sessionLength) shows 23:00 and keeps ticking live.
    saveFocusSession({
      version: 1,
      selectedTarget: { type: "note", id: "note-1" },
      sessionLength: 25 * 60,
      isRunning: true,
      startedAt: Date.now() - 2 * 60 * 1000,
      timeLeft: 24 * 60 + 4,
      hasCompletedSession: false,
      sessionCount: 1,
    });
    const live = legacyImportForStore(loadStoredFocusSession())!;
    seedPersistedTimer({ ...live, endsAt: live.deadlineMs });
    window.localStorage.removeItem(FOCUS_SESSION_STORAGE_KEY);
    rehydrateFocusTimerStoreFromStorage();

    const view = render(<FocusWorkspace userId={userId} />);
    expect(view.getByText("23:00")).toBeInTheDocument();
    expect(view.getByRole("button", { name: /^Pause$/i })).toBeInTheDocument();
    expect(
      view.queryByRole("button", { name: /^Continue$/i }),
    ).not.toBeInTheDocument();

    const storedBeforeWait = JSON.parse(
      window.localStorage.getItem(FOCUS_TIMER_STORAGE_KEY)!,
    ).state;
    expect(storedBeforeWait.status).toBe("running");

    await act(async () => {
      vi.advanceTimersByTime(18 * 1000);
    });
    expect(view.getByText("22:42")).toBeInTheDocument();
    expect(view.getByRole("button", { name: /^Pause$/i })).toBeInTheDocument();

    fireEvent.click(view.getByRole("button", { name: /^Pause$/i }));
    expect(view.getByRole("button", { name: /^Continue$/i })).toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(18 * 1000);
    });
    expect(view.getByText("22:42")).toBeInTheDocument();
  });

  it("wine new-document delayed mount (App skeleton, no pagehide) Continue frozen at last painted remaining", async () => {
    // Binding: Preview Soft PASS on c1aa8be dispatched pagehide on a live heap
    // (Playwright page.reload). Wine hard refresh is a new document: the dying
    // page's epoch remount never paints, and App shows a loading skeleton
    // before lazy Focus mounts. Do not dispatch pagehide/pageshow here.
    saveFocusSession({
      version: 1,
      selectedTarget: { type: "note", id: "note-1" },
      sessionLength: 25 * 60,
      isRunning: true,
      startedAt: Date.now() - 12 * 1000,
      timeLeft: 24 * 60 + 48,
      hasCompletedSession: false,
      sessionCount: 1,
    });
    prepareFocusTimerStorageForNewDocument();
    rehydrateFocusTimerStoreFromStorage();

    function DelayedFocus({
      userId,
      ready,
    }: {
      userId: string;
      ready: boolean;
    }) {
      if (!ready) return <div>Loading view…</div>;
      return <FocusWorkspace userId={userId} />;
    }

    const view = render(<DelayedFocus userId={userId} ready={false} />);
    expect(view.getByText("Loading view…")).toBeInTheDocument();
    expect(
      view.queryByRole("button", { name: /^Pause$/i }),
    ).not.toBeInTheDocument();
    view.rerender(<DelayedFocus userId={userId} ready={true} />);

    expect(view.getByText("24:48")).toBeInTheDocument();
    expect(view.getByRole("button", { name: /^Continue$/i })).toBeInTheDocument();
    expect(
      view.queryByRole("button", { name: /^Pause$/i }),
    ).not.toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(18 * 1000);
    });
    expect(view.getByText("24:48")).toBeInTheDocument();
    expect(view.getByRole("button", { name: /^Continue$/i })).toBeInTheDocument();

    fireEvent.click(view.getByRole("button", { name: /^Continue$/i }));
    expect(view.getByRole("button", { name: /^Pause$/i })).toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(18 * 1000);
    });
    expect(view.getByText("24:30")).toBeInTheDocument();
  });

  function mockHardDocumentReload() {
    navigationTypeSpy = vi
      .spyOn(performance, "getEntriesByType")
      .mockImplementation((type) => {
        if (type === "navigation") {
          return [{ type: "reload" } as PerformanceNavigationTiming];
        }
        return [];
      });
  }

  function seedPersistedTimer(state: Record<string, unknown>) {
    window.localStorage.setItem(
      FOCUS_TIMER_STORAGE_KEY,
      JSON.stringify({ state, version: 0 }),
    );
  }

  function rehydrateFocusTimerStoreFromStorage() {
    const raw = window.localStorage.getItem(FOCUS_TIMER_STORAGE_KEY);
    if (!raw) {
      useFocusTimerStore.setState({ ...initialFocusTimerData });
      return;
    }
    const parsed = JSON.parse(raw) as { state: Record<string, unknown> };
    useFocusTimerStore.setState({
      ...initialFocusTimerData,
      ...parsed.state,
    });
  }

  it("Ctrl+Shift+R hard reload keeps Continue frozen through burst click, then Continue resumes", async () => {
    // Wine Product×2: Ctrl+Shift+R WHILE Pause live still Pause and the
    // clock ticked. New-document hydrate lands Continue, then the session
    // button arms from reload-burst click/focus-restore. Playwright
    // page.reload Soft PASS never replayed that click.
    mockHardDocumentReload();
    saveFocusSession({
      version: 1,
      selectedTarget: { type: "note", id: "note-1" },
      sessionLength: 25 * 60,
      isRunning: true,
      startedAt: Date.now() - 8 * 1000,
      timeLeft: 24 * 60 + 52,
      hasCompletedSession: false,
      sessionCount: 1,
    });
    prepareFocusTimerStorageForNewDocument();
    rehydrateFocusTimerStoreFromStorage();

    const view = render(<FocusWorkspace userId={userId} />);
    expect(view.getByText("24:52")).toBeInTheDocument();
    expect(view.getByRole("button", { name: /^Continue$/i })).toBeInTheDocument();

    fireEvent.click(view.getByRole("button", { name: /^Continue$/i }));
    expect(view.getByRole("button", { name: /^Continue$/i })).toBeInTheDocument();
    expect(
      view.queryByRole("button", { name: /^Pause$/i }),
    ).not.toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(15 * 1000);
    });
    expect(view.getByText("24:52")).toBeInTheDocument();
    expect(view.getByRole("button", { name: /^Continue$/i })).toBeInTheDocument();

    fireEvent.click(view.getByRole("button", { name: /^Continue$/i }));
    expect(view.getByRole("button", { name: /^Pause$/i })).toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(18 * 1000);
    });
    expect(view.getByText("24:34")).toBeInTheDocument();
  });

  it("hard reload of a live persist-store run hydrates Continue frozen with no auto-start", async () => {
    // Regressed by 9ae5ce7: the live authority moved to
    // researchquest-focus-timer. Boot still paused rq_focus_session, but
    // zustand persist rehydrated status=running and the clock kept ticking.
    mockHardDocumentReload();
    const remaining = 24 * 60 + 40;
    const now = Date.now();
    const deadlineMs = now + remaining * 1000;
    seedPersistedTimer({
      selectedTarget: { type: "note", id: "note-1" },
      sessionLength: 25 * 60,
      status: "running",
      deadlineMs,
      endsAt: deadlineMs,
      remainingSec: 25 * 60,
      startedAtMs: now - 20 * 1000,
      runId: "reload-run",
      sessionCount: 1,
      awardedRunId: null,
    });
    persistPausedFocusSession({
      selectedTarget: { type: "note", id: "note-1" },
      sessionLength: 25 * 60,
      liveIsRunning: true,
      liveStartedAt: now - 20 * 1000,
      deadline: deadlineMs,
      timeLeft: remaining,
      hasCompletedSession: false,
      sessionCount: 1,
      keepAlive: true,
    });
    prepareFocusTimerStorageForNewDocument();
    rehydrateFocusTimerStoreFromStorage();

    const view = render(<FocusWorkspace userId={userId} />);
    expect(view.getByText("24:40")).toBeInTheDocument();
    expect(view.getByRole("button", { name: /^Continue$/i })).toBeInTheDocument();
    expect(
      view.queryByRole("button", { name: /^Pause$/i }),
    ).not.toBeInTheDocument();

    fireEvent.click(view.getByRole("button", { name: /^Continue$/i }));
    expect(view.getByRole("button", { name: /^Continue$/i })).toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(18 * 1000);
    });
    expect(view.getByText("24:40")).toBeInTheDocument();
    expect(view.getByRole("button", { name: /^Continue$/i })).toBeInTheDocument();

    fireEvent.click(view.getByRole("button", { name: /^Continue$/i }));
    expect(view.getByRole("button", { name: /^Pause$/i })).toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(18 * 1000);
    });
    expect(view.getByText("24:22")).toBeInTheDocument();
  });

  it("hard reload of a paused persist-store run stays Continue frozen with no auto-start", async () => {
    mockHardDocumentReload();
    seedPersistedTimer({
      selectedTarget: { type: "note", id: "note-1" },
      sessionLength: 25 * 60,
      status: "paused",
      deadlineMs: null,
      endsAt: null,
      remainingSec: 24 * 60 + 12,
      startedAtMs: null,
      runId: "paused-run",
      sessionCount: 1,
      awardedRunId: null,
    });
    prepareFocusTimerStorageForNewDocument();
    rehydrateFocusTimerStoreFromStorage();

    const view = render(<FocusWorkspace userId={userId} />);
    expect(view.getByText("24:12")).toBeInTheDocument();
    expect(view.getByRole("button", { name: /^Continue$/i })).toBeInTheDocument();

    fireEvent.click(view.getByRole("button", { name: /^Continue$/i }));
    expect(view.getByRole("button", { name: /^Continue$/i })).toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(8 * 1000);
    });
    expect(view.getByText("24:12")).toBeInTheDocument();
  });

  it("hard reload hydrate of a paused snapshot shows Continue frozen, then Continue resumes live", async () => {
    // Pre-fix style snapshot without a deadline restores as a paused
    // Continue-hold at the last painted remaining — no spurious wall-clock
    // jump — and Continue resumes the live countdown from there.
    mockHardDocumentReload();
    saveFocusSession({
      version: 1,
      selectedTarget: { type: "note", id: "note-1" },
      sessionLength: 25 * 60,
      isRunning: true,
      startedAt: Date.now() - 8 * 1000,
      timeLeft: 24 * 60 + 52,
      hasCompletedSession: false,
      sessionCount: 1,
    });
    prepareFocusTimerStorageForNewDocument();
    rehydrateFocusTimerStoreFromStorage();

    const view = render(<FocusWorkspace userId={userId} />);
    expect(view.getByText("24:52")).toBeInTheDocument();
    expect(view.getByRole("button", { name: /^Continue$/i })).toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(15 * 1000);
    });
    expect(view.getByText("24:52")).toBeInTheDocument();
    expect(view.getByRole("button", { name: /^Continue$/i })).toBeInTheDocument();

    fireEvent.click(view.getByRole("button", { name: /^Continue$/i }));
    expect(view.getByRole("button", { name: /^Pause$/i })).toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(18 * 1000);
    });
    expect(view.getByText("24:34")).toBeInTheDocument();
  });

  it("Ctrl+Shift+R empty Focus stays Start-only; Start then Pause still work immediately", async () => {
    mockHardDocumentReload();
    expect(window.localStorage.getItem(FOCUS_SESSION_STORAGE_KEY)).toBeNull();
    render(<FocusWorkspace userId={userId} />);
    expect(screen.getByText("25:00")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Start focus/i }),
    ).toBeDisabled();
    expect(
      screen.queryByRole("button", { name: /^Continue$/i }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByText("My Note"));
    fireEvent.click(screen.getByText("Start focus"));
    expect(screen.getByRole("button", { name: /^Pause$/i })).toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(5 * 1000);
    });
    expect(screen.getByText("24:55")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Pause$/i }));
    expect(
      screen.getByRole("button", { name: /^Continue$/i }),
    ).toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(5 * 1000);
    });
    expect(screen.getByText("24:55")).toBeInTheDocument();
  });

  it("hard refresh (new heap) boot-rewrites rq_focus_session then cold-hydrates Continue frozen", async () => {
    // Wine Soft FAIL @ 7a9fdd27: Start → hard refresh still Pause + tick.
    // Playwright page.reload Soft PASS was live-heap pagehide, not a new
    // document. Real hard refresh never paints that remount — Continue must
    // come from paused storage + a fresh FocusWorkspace mount.
    persistPausedFocusSession({
      selectedTarget: { type: "note", id: "note-1" },
      sessionLength: 25 * 60,
      liveIsRunning: true,
      liveStartedAt: Date.now() - 5 * 1000,
      timeLeft: 24 * 60 + 55,
      hasCompletedSession: false,
      sessionCount: 1,
      keepAlive: false,
    });
    prepareFocusTimerStorageForNewDocument();
    rehydrateFocusTimerStoreFromStorage();

    const view = render(<FocusWorkspace userId={userId} />);
    expect(view.getByText("24:55")).toBeInTheDocument();
    expect(view.getByRole("button", { name: /^Continue$/i })).toBeInTheDocument();
    expect(
      view.queryByRole("button", { name: /^Pause$/i }),
    ).not.toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(18 * 1000);
    });
    expect(view.getByText("24:55")).toBeInTheDocument();
    expect(view.getByRole("button", { name: /^Continue$/i })).toBeInTheDocument();

    fireEvent.click(view.getByRole("button", { name: /^Continue$/i }));
    expect(view.getByRole("button", { name: /^Pause$/i })).toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(18 * 1000);
    });
    expect(view.getByText("24:37")).toBeInTheDocument();
  });

  it("bfcache pageshow of a running session keeps the live countdown running", async () => {
    render(<FocusWorkspace userId={userId} />);
    fireEvent.click(screen.getByText("My Note"));
    fireEvent.click(screen.getByText("Start focus"));
    await act(async () => {
      vi.advanceTimersByTime(60 * 1000);
    });
    expect(screen.getByText("24:00")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Pause$/i })).toBeInTheDocument();

    await act(async () => {
      dispatchPageShow(true);
    });

    // A live run is never frozen by page lifecycle events.
    expect(screen.getByRole("button", { name: /^Pause$/i })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^Continue$/i }),
    ).not.toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(60 * 1000);
    });
    expect(screen.getByText("23:00")).toBeInTheDocument();
  });

  it("pageshow(false) of a live running heap keeps ticking, never Continue", async () => {
    render(<FocusWorkspace userId={userId} />);
    fireEvent.click(screen.getByText("My Note"));
    fireEvent.click(screen.getByText("Start focus"));
    await act(async () => {
      vi.advanceTimersByTime(17 * 1000);
    });
    expect(screen.getByText("24:43")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Pause$/i })).toBeInTheDocument();

    await act(async () => {
      dispatchPageShow(false);
    });

    expect(screen.getByRole("button", { name: /^Pause$/i })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^Continue$/i }),
    ).not.toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(18 * 1000);
    });
    expect(screen.getByText("24:25")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Pause$/i })).toBeInTheDocument();
  });

  it("same-document replace of a live run keeps ticking, never Continue", async () => {
    render(<FocusWorkspace userId={userId} />);
    fireEvent.click(screen.getByText("My Note"));
    fireEvent.click(screen.getByText("Start focus"));
    await act(async () => {
      vi.advanceTimersByTime(12 * 1000);
    });
    expect(screen.getByText("24:48")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Pause$/i })).toBeInTheDocument();

    await act(async () => {
      dispatchReplaceNavigate();
    });

    expect(screen.getByRole("button", { name: /^Pause$/i })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^Continue$/i }),
    ).not.toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(18 * 1000);
    });
    expect(screen.getByText("24:30")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Pause$/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Pause$/i }));
    expect(screen.getByRole("button", { name: /^Continue$/i })).toBeInTheDocument();
  });

  it("pagehide of a running session (no visibility hide) keeps ticking, and remount resumes live", async () => {
    const { unmount } = render(<FocusWorkspace userId={userId} />);
    fireEvent.click(screen.getByText("My Note"));
    fireEvent.click(screen.getByText("Start focus"));
    await act(async () => {
      vi.advanceTimersByTime(21 * 1000);
    });
    expect(screen.getByText("24:39")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Pause$/i })).toBeInTheDocument();

    await act(async () => {
      dispatchPageHide();
    });

    expect(screen.getByRole("button", { name: /^Pause$/i })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^Continue$/i }),
    ).not.toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(18 * 1000);
    });
    expect(screen.getByText("24:21")).toBeInTheDocument();

    unmount();
    const view = render(<FocusWorkspace userId={userId} />);
    expect(view.getByText("24:21")).toBeInTheDocument();
    expect(view.getByRole("button", { name: /^Pause$/i })).toBeInTheDocument();
    expect(
      view.queryByRole("button", { name: /^Continue$/i }),
    ).not.toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(18 * 1000);
    });
    expect(view.getByText("24:03")).toBeInTheDocument();
    expect(view.getByRole("button", { name: /^Pause$/i })).toBeInTheDocument();
  });

  function KeyedFocusWorkspace({ userId }: { userId: string }) {
    const epoch = useFocusHydrateEpoch();
    return <FocusWorkspace key={epoch} userId={userId} />;
  }

  it("pagehide remounts keyed Focus from the live run, still ticking", async () => {
    render(<KeyedFocusWorkspace userId={userId} />);
    fireEvent.click(screen.getByText("My Note"));
    fireEvent.click(screen.getByText("Start focus"));
    await act(async () => {
      vi.advanceTimersByTime(21 * 1000);
    });
    expect(screen.getByText("24:39")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Pause$/i })).toBeInTheDocument();

    await act(async () => {
      dispatchPageHide();
    });

    // The hydrate-epoch remount resumes the same live deadline — no freeze.
    expect(screen.getByRole("button", { name: /^Pause$/i })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^Continue$/i }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("24:39")).toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(18 * 1000);
    });
    expect(screen.getByText("24:21")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Pause$/i })).toBeInTheDocument();
  });

  it("visibility hide of a running session keeps ticking against the deadline", async () => {
    render(<FocusWorkspace userId={userId} />);
    fireEvent.click(screen.getByText("My Note"));
    fireEvent.click(screen.getByText("Start focus"));
    await act(async () => {
      vi.advanceTimersByTime(17 * 1000);
    });
    expect(screen.getByText("24:43")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Pause$/i })).toBeInTheDocument();

    await act(async () => {
      dispatchVisibility(true);
    });

    // Hiding the tab never pauses: the run stays live and wall time counts.
    expect(screen.getByRole("button", { name: /^Pause$/i })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^Continue$/i }),
    ).not.toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(18 * 1000);
    });
    expect(screen.getByText("24:25")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Pause$/i })).toBeInTheDocument();
    expect(awardXP).not.toHaveBeenCalled();

    await act(async () => {
      dispatchVisibility(false);
    });
    expect(screen.getByText("24:25")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Pause$/i }));
    expect(screen.getByRole("button", { name: /^Continue$/i })).toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(18 * 1000);
    });
    expect(screen.getByText("24:25")).toBeInTheDocument();
  });

  it("visibility hide after resume keeps ticking against the shifted deadline", async () => {
    render(<FocusWorkspace userId={userId} />);
    fireEvent.click(screen.getByText("My Note"));
    fireEvent.click(screen.getByText("Start focus"));
    await act(async () => {
      vi.advanceTimersByTime(17 * 1000);
    });
    fireEvent.click(screen.getByRole("button", { name: /^Pause$/i }));
    fireEvent.click(screen.getByRole("button", { name: /^Continue$/i }));
    await act(async () => {
      vi.advanceTimersByTime(2 * 1000);
    });
    expect(screen.getByText("24:41")).toBeInTheDocument();

    await act(async () => {
      dispatchVisibility(true);
    });

    expect(screen.getByRole("button", { name: /^Pause$/i })).toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(18 * 1000);
    });
    expect(screen.getByText("24:23")).toBeInTheDocument();
  });

  it("live persistPaused snapshot hydrates running against the reconstructed deadline", async () => {
    // persistPausedFocusSession writes a live run through (isRunning true with
    // its startedAt anchor). A cold mount resumes it live against the
    // reconstructed deadline instead of freezing at the last paint.
    persistPausedFocusSession({
      selectedTarget: { type: "note", id: "note-1" },
      sessionLength: 25 * 60,
      liveIsRunning: true,
      liveStartedAt: Date.now() - 17 * 1000,
      timeLeft: 24 * 60 + 43,
      hasCompletedSession: false,
      sessionCount: 1,
      keepAlive: false,
    });
    const live = legacyImportForStore(loadStoredFocusSession())!;
    seedPersistedTimer({ ...live, endsAt: live.deadlineMs });
    window.localStorage.removeItem(FOCUS_SESSION_STORAGE_KEY);
    rehydrateFocusTimerStoreFromStorage();

    const view = render(<FocusWorkspace userId={userId} />);
    expect(view.getByText("24:43")).toBeInTheDocument();
    expect(view.getByRole("button", { name: /^Pause$/i })).toBeInTheDocument();
    expect(
      view.queryByRole("button", { name: /^Continue$/i }),
    ).not.toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(18 * 1000);
    });
    expect(view.getByText("24:25")).toBeInTheDocument();
    expect(view.getByRole("button", { name: /^Pause$/i })).toBeInTheDocument();
  });

  it("completes a session that ended while away, awarding XP only once", async () => {
    const { unmount } = render(<FocusWorkspace userId={userId} />);
    fireEvent.click(screen.getByText("My Note"));
    fireEvent.click(screen.getByText("Start focus"));

    unmount();

    await act(async () => {
      vi.advanceTimersByTime(30 * 60 * 1000);
    });

    const { unmount: unmountAgain } = render(
      <FocusWorkspace userId={userId} />,
    );
    expect(awardXP).toHaveBeenCalledTimes(1);
    expect(awardXP).toHaveBeenCalledWith(userId, 50, "complete_focus_session", expect.objectContaining({
      durationMinutes: 25,
    }));
    expect(supabaseUpsert).toHaveBeenCalledTimes(1);

    // A further remount must not re-award XP for the same session.
    unmountAgain();
    render(<FocusWorkspace userId={userId} />);
    expect(awardXP).toHaveBeenCalledTimes(1);
    expect(supabaseUpsert).toHaveBeenCalledTimes(1);
  });

  it("resets clear the persisted session", async () => {
    const { unmount } = render(<FocusWorkspace userId={userId} />);
    fireEvent.click(screen.getByText("My Note"));
    fireEvent.click(screen.getByText("Start focus"));

    unmount();
    await act(async () => {
      vi.advanceTimersByTime(5 * 60 * 1000);
    });

    // The remount resumes the live run against the deadline (20:00), and
    // Reset returns to an idle Start-only session with storage cleared.
    const { getByText, getByRole, queryByRole, unmount: unmountAgain } = render(
      <FocusWorkspace userId={userId} />,
    );
    expect(getByText("20:00")).toBeInTheDocument();
    expect(getByRole("button", { name: /^Pause$/i })).toBeInTheDocument();
    fireEvent.click(getByText("Reset"));
    fireEvent.click(screen.getByRole("button", { name: "Discard run" }));
    expect(getByText("25:00")).toBeInTheDocument();
    expect(getByText("Start focus")).toBeInTheDocument();
    expect(queryByRole("button", { name: /^Continue$/i })).not.toBeInTheDocument();
    expect(window.localStorage.getItem(FOCUS_SESSION_STORAGE_KEY)).toBeNull();

    unmountAgain();
    const next = render(<FocusWorkspace userId={userId} />);
    expect(next.getByText("25:00")).toBeInTheDocument();
    expect(next.getByText("Start focus")).toBeInTheDocument();
  });

  it("StrictMode remount of a stored running session resumes live and completes exactly once", async () => {
    // Seed a running session that started 5 minutes ago.
    saveFocusSession({
      version: 1,
      selectedTarget: { type: "note", id: "note-1" },
      sessionLength: 25 * 60,
      isRunning: true,
      startedAt: Date.now() - 5 * 60 * 1000,
      timeLeft: 20 * 60,
      hasCompletedSession: false,
    });
    const live = legacyImportForStore(loadStoredFocusSession())!;
    seedPersistedTimer({ ...live, endsAt: live.deadlineMs });
    window.localStorage.removeItem(FOCUS_SESSION_STORAGE_KEY);
    rehydrateFocusTimerStoreFromStorage();

    const { unmount, getByText, getByRole } = render(
      <StrictMode>
        <FocusWorkspace userId={userId} />
      </StrictMode>,
    );

    // The second StrictMode setup must not wipe the restored session. The
    // seeded run (started 5 minutes ago) resumes live against the wall clock.
    expect(getByText("20:00")).toBeInTheDocument();
    expect(getByRole("button", { name: /^Pause$/i })).toBeInTheDocument();

    const stored = JSON.parse(
      window.localStorage.getItem(FOCUS_TIMER_STORAGE_KEY)!,
    ).state;
    expect(stored.status).toBe("running");
    expect(stored.remainingSec).toBe(20 * 60);

    await act(async () => {
      vi.advanceTimersByTime(60 * 1000);
    });
    expect(getByText("19:00")).toBeInTheDocument();

    fireEvent.click(getByRole("button", { name: /^Pause$/i }));
    expect(getByRole("button", { name: /^Continue$/i })).toBeInTheDocument();
    fireEvent.click(getByRole("button", { name: /^Continue$/i }));
    await act(async () => {
      vi.advanceTimersByTime(60 * 1000);
    });
    expect(getByText("18:00")).toBeInTheDocument();

    // Complete the session while away, then remount in StrictMode.
    unmount();
    await act(async () => {
      vi.advanceTimersByTime(30 * 60 * 1000);
    });

    const { unmount: unmountAgain } = render(
      <StrictMode>
        <FocusWorkspace userId={userId} />
      </StrictMode>,
    );

    // StrictMode double-invokes effects, but XP + insert must fire exactly once.
    expect(awardXP).toHaveBeenCalledTimes(1);
    expect(awardXP).toHaveBeenCalledWith(userId, 50, "complete_focus_session", expect.objectContaining({
      durationMinutes: 25,
    }));
    expect(supabaseUpsert).toHaveBeenCalledTimes(1);

    // A further remount must not re-award the same completed session.
    unmountAgain();
    render(
      <StrictMode>
        <FocusWorkspace userId={userId} />
      </StrictMode>,
    );
    expect(awardXP).toHaveBeenCalledTimes(1);
    expect(supabaseUpsert).toHaveBeenCalledTimes(1);
  });

  it("uses secondary text tokens for timer metadata on the gridded session chrome", () => {
    render(<FocusWorkspace userId={userId} />);
    const sessionLabel = screen.getByText(/SESSION 01 · 25 MIN · FOCUS/);
    expect(sessionLabel).toHaveClass("text-text-secondary");
    expect(sessionLabel).not.toHaveClass("text-text-tertiary");
    const remainingRow = screen.getByText("Time remaining").parentElement;
    expect(remainingRow).toHaveClass("text-text-secondary");
    expect(remainingRow).not.toHaveClass("text-text-tertiary");
    expect(screen.getByText(/0% complete/)).toBeInTheDocument();
  });

  it("shows a printed session label and increments the ordinal on each fresh start", async () => {
    const { unmount, getByText } = render(<FocusWorkspace userId={userId} />);
    expect(getByText(/SESSION 01 · 25 MIN · FOCUS/)).toBeInTheDocument();

    fireEvent.click(screen.getByText("My Note"));
    fireEvent.click(screen.getByText("Start focus"));
    expect(getByText(/SESSION 01 · 25 MIN · NOTE/)).toBeInTheDocument();

    // Pausing and continuing does not count as a new session.
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    fireEvent.click(screen.getByText("Pause"));
    expect(getByText("Continue")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Continue"));
    expect(getByText(/SESSION 01 · 25 MIN · NOTE/)).toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(25 * 60 * 1000 + 1000);
    });

    const storedAfterCompletion = JSON.parse(
      window.localStorage.getItem(FOCUS_TIMER_STORAGE_KEY)!,
    ).state;
    expect(storedAfterCompletion.sessionCount).toBe(1);

    // A fresh start after completion is a new session.
    fireEvent.click(screen.getByText("Start focus"));
    expect(getByText(/SESSION 02 · 25 MIN · NOTE/)).toBeInTheDocument();

    const storedAfterRestart = JSON.parse(
      window.localStorage.getItem(FOCUS_TIMER_STORAGE_KEY)!,
    ).state;
    expect(storedAfterRestart.sessionCount).toBe(2);

    // The ordinal persists across remounts.
    unmount();
    const next = render(<FocusWorkspace userId={userId} />);
    expect(next.getByText(/SESSION 02 · 25 MIN · NOTE/)).toBeInTheDocument();
  });

  const credited = (xpEarned: number) => ({
    xpEarned,
    level: 1,
    leveledUp: false,
    streak: 1,
    achievementsEarned: [],
  });

  it.each([
    ["the award fails", () => Promise.resolve(null), "XP not confirmed"],
    ["the award rejects", () => Promise.reject(new Error("offline")), "XP not confirmed"],
    ["the award is still in flight", () => new Promise<never>(() => {}), "XP pending"],
    ["the daily cap is reached", () => Promise.resolve(credited(0)), "No XP added (daily cap reached)"],
    ["the cap clips the award", () => Promise.resolve(credited(10)), "+10 XP (daily cap)"],
  ])("never shows the nominal XP as earned when %s", async (_name, answer, label) => {
    vi.mocked(awardXP).mockImplementationOnce(answer);
    render(<FocusWorkspace userId={userId} />);
    fireEvent.click(screen.getByText("My Note"));
    fireEvent.click(screen.getByText("Start focus"));

    await act(async () => {
      vi.advanceTimersByTime(25 * 60 * 1000 + 1000);
    });

    expect(screen.getByText(`25 MIN · ${label}`)).toBeInTheDocument();
    expect(screen.queryByText(/\+50 XP/)).toBeNull();
  });

  it("keeps the awarded XP on the receipt across a remount and a rehydrate", async () => {
    vi.mocked(awardXP).mockResolvedValueOnce(credited(50));
    const first = render(<FocusWorkspace userId={userId} />);
    fireEvent.click(screen.getByText("My Note"));
    fireEvent.click(screen.getByText("Start focus"));
    await act(async () => {
      vi.advanceTimersByTime(25 * 60 * 1000 + 1000);
    });
    first.unmount();
    await act(async () => {
      await useFocusTimerStore.persist.rehydrate();
    });
    render(<FocusWorkspace userId={userId} />);
    expect(screen.getByText("25 MIN · +50 XP")).toBeInTheDocument();
  });

  it("renders the completion colophon with the actually awarded (boosted) XP", async () => {
    vi.mocked(awardXP).mockResolvedValueOnce({
      xpEarned: 75,
      level: 5,
      leveledUp: false,
      streak: 6,
      achievementsEarned: [],
    });

    render(<FocusWorkspace userId={userId} />);
    fireEvent.click(screen.getByText("My Note"));
    fireEvent.click(screen.getByText("Start focus"));

    await act(async () => {
      vi.advanceTimersByTime(25 * 60 * 1000 + 1000);
    });

    expect(screen.getByText("Colophon")).toBeInTheDocument();
    expect(screen.getByText(/25 MIN · \+75 XP/)).toBeInTheDocument();
  });

  it("formats a date-only Focus due line without a UTC midnight time", () => {
    render(<FocusWorkspace userId={userId} />);
    fireEvent.click(screen.getByText("Gym"));
    const dueLine = screen.getByText(/^Due /);
    const expected = new Date(2026, 8, 28).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
    });
    expect(dueLine.textContent).toBe(`Due ${expected}`);
    expect(dueLine.textContent).not.toMatch(/\d{1,2}:\d{2}/);
    expect(dueLine.textContent).not.toMatch(/\b(?:AM|PM)\b/i);
  });

  it("offers Mark task done after a task session completes", async () => {
    render(<FocusWorkspace userId={userId} />);
    fireEvent.click(screen.getByText("Gym"));
    fireEvent.click(screen.getByText("Start focus"));

    await act(async () => {
      vi.advanceTimersByTime(25 * 60 * 1000 + 1000);
    });

    fireEvent.click(screen.getByRole("button", { name: "Mark task done?" }));
    expect(markTaskDoneMock).toHaveBeenCalledWith("task-1");
    expect(completeTaskMock).not.toHaveBeenCalled();
  });

  it("does not offer Mark task done again when the task was already completed elsewhere", async () => {
    taskDueFixture.completed = true;
    useFocusTimerStore.getState().selectTarget({ type: "task", id: "task-1" });
    render(<FocusWorkspace userId={userId} />);
    fireEvent.click(screen.getByText("Start focus"));

    await act(async () => {
      vi.advanceTimersByTime(25 * 60 * 1000 + 1000);
    });

    expect(screen.queryByRole("button", { name: "Mark task done?" })).toBeNull();
    expect(screen.getByText("Task completed")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reopen task" }));
    expect(completeTaskMock).toHaveBeenCalledWith("task-1");
    expect(markTaskDoneMock).not.toHaveBeenCalled();
  });

  it("lets you start a freeform session without an entity", () => {
    render(<FocusWorkspace userId={userId} />);
    fireEvent.change(screen.getByLabelText("Focus without an entity"), {
      target: { value: "Write the outline" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Use" }));
    expect(screen.getByRole("heading", { name: "Write the outline" })).toBeInTheDocument();
    expect(screen.getByText("Start focus")).not.toBeDisabled();
  });

  it("saves a completed freeform run with a null target id and an entity run with its id", async () => {
    const { unmount } = render(<FocusWorkspace userId={userId} />);
    fireEvent.change(screen.getByLabelText("Focus without an entity"), {
      target: { value: "Write the outline" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Use" }));
    fireEvent.click(screen.getByText("Start focus"));
    await act(async () => {
      vi.advanceTimersByTime(25 * 60 * 1000 + 500);
    });
    expect(supabaseUpsert).toHaveBeenCalledTimes(1);
    expect(supabaseUpsert.mock.calls[0][0]).toMatchObject({
      user_id: userId,
      duration_seconds: 1500,
      target_type: "freeform",
      target_id: null,
    });
    unmount();

    useFocusTimerStore.setState({ ...initialFocusTimerData });
    render(<FocusWorkspace userId={userId} />);
    fireEvent.click(screen.getByText("My Note"));
    fireEvent.click(screen.getByText("Start focus"));
    await act(async () => {
      vi.advanceTimersByTime(25 * 60 * 1000 + 500);
    });
    expect(supabaseUpsert).toHaveBeenCalledTimes(2);
    expect(supabaseUpsert.mock.calls[1][0]).toMatchObject({
      target_type: "note",
      target_id: "note-1",
    });
  });

  it("lets a running timer pause when its target is no longer available", async () => {
    useFocusTimerStore.getState().start({
      selectedTarget: { type: "note", id: "deleted-note" },
      sessionLength: 25 * 60,
    });
    render(<FocusWorkspace userId={userId} />);
    await act(async () => {
      vi.advanceTimersByTime(10_000);
    });

    expect(screen.getByText(/no longer available/)).toBeInTheDocument();
    const pause = screen.getByRole("button", { name: "Pause" });
    expect(pause).not.toBeDisabled();
    fireEvent.click(pause);

    const paused = useFocusTimerStore.getState();
    expect(paused.status).toBe("paused");
    expect(paused.remainingSec).toBe(25 * 60 - 10);
    // Continue needs a target again, so it stays disabled until recovery.
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    fireEvent.click(screen.getByRole("button", { name: "Discard run" }));
    expect(useFocusTimerStore.getState().status).toBe("idle");
  });

  for (const live of ["running", "paused"] as const) {
    it(`queues a new duration preset for the next run while ${live} without touching the current run`, async () => {
      render(<FocusWorkspace userId={userId} />);
      fireEvent.click(screen.getByText("My Note"));
      fireEvent.click(screen.getByText("Start focus"));
      await act(async () => {
        vi.advanceTimersByTime(60_000);
      });
      if (live === "paused") fireEvent.click(screen.getByRole("button", { name: "Pause" }));
      const before = useFocusTimerStore.getState();

      fireEvent.click(screen.getByRole("button", { name: /45 min/ }));

      const after = useFocusTimerStore.getState();
      expect(after.status).toBe(live);
      expect(after.runId).toBe(before.runId);
      expect(after.deadlineMs).toBe(before.deadlineMs);
      expect(after.remainingSec).toBe(before.remainingSec);
      expect(after.sessionLength).toBe(25 * 60);
      expect(after.nextSessionLength).toBe(45 * 60);
      expect(screen.getByText(/Next run: 45 min/)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /45 min/ })).toHaveAttribute("aria-pressed", "true");

      // Reset arms the queued length; the next start uses it.
      fireEvent.click(screen.getByRole("button", { name: "Reset" }));
      fireEvent.click(screen.getByRole("button", { name: "Discard run" }));
      expect(useFocusTimerStore.getState()).toMatchObject({
        status: "idle",
        sessionLength: 45 * 60,
        nextSessionLength: null,
        remainingSec: 45 * 60,
      });
    });
  }

  it("starts the next run at the queued length after the current run completes", async () => {
    render(<FocusWorkspace userId={userId} />);
    fireEvent.click(screen.getByText("My Note"));
    fireEvent.click(screen.getByText("Start focus"));
    fireEvent.click(screen.getByRole("button", { name: /45 min/ }));
    await act(async () => {
      vi.advanceTimersByTime(25 * 60 * 1000 + 500);
    });
    expect(supabaseUpsert.mock.calls[0][0]).toMatchObject({ duration_seconds: 1500 });
    fireEvent.click(screen.getByText("Start focus"));
    expect(useFocusTimerStore.getState()).toMatchObject({
      status: "running",
      sessionLength: 45 * 60,
      remainingSec: 45 * 60,
      nextSessionLength: null,
    });
  });

  describe("switching targets during a live run", () => {
    const startNoteRun = async () => {
      render(<FocusWorkspace userId={userId} />);
      fireEvent.click(screen.getByText("My Note"));
      fireEvent.click(screen.getByText("Start focus"));
      await act(async () => {
        vi.advanceTimersByTime(5 * 60 * 1000);
      });
      return useFocusTimerStore.getState();
    };

    it("keeps the run and its clock when the switch is declined", async () => {
      const before = await startNoteRun();
      fireEvent.click(screen.getByText("Gym"));

      const dialog = screen.getByRole("alertdialog");
      expect(dialog).toHaveTextContent("05:00 of elapsed work");
      // Nothing changes while the question is open.
      expect(useFocusTimerStore.getState().runId).toBe(before.runId);

      fireEvent.click(screen.getByRole("button", { name: "Keep working" }));
      const after = useFocusTimerStore.getState();
      expect(after).toMatchObject({
        status: "running",
        runId: before.runId,
        deadlineMs: before.deadlineMs,
        selectedTarget: { type: "note", id: "note-1" },
      });
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });

    it("stops the run without recording a completion when the switch is confirmed", async () => {
      await startNoteRun();
      fireEvent.click(screen.getByText("Gym"));
      fireEvent.click(screen.getByRole("button", { name: "Switch target" }));

      expect(useFocusTimerStore.getState()).toMatchObject({
        status: "idle",
        runId: null,
        deadlineMs: null,
        selectedTarget: { type: "task", id: "task-1" },
        remainingSec: 25 * 60,
      });
      expect(supabaseUpsert).not.toHaveBeenCalled();
      expect(awardXP).not.toHaveBeenCalled();
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });

    it("asks before an explicit Today handoff retargets a live run", async () => {
      (useAppStore as any).getState = () => ({
        tasks: [{ id: "task-1", title: "Gym" }],
        setSelectedNote: vi.fn(),
        setSelectedPaper: vi.fn(),
      });
      const before = await startNoteRun();
      await act(async () => {
        useTodayPlanStore.getState().setPendingFocusTaskId("task-1");
      });

      expect(screen.getByRole("alertdialog")).toBeInTheDocument();
      expect(useFocusTimerStore.getState().runId).toBe(before.runId);
      fireEvent.click(screen.getByRole("button", { name: "Keep working" }));
      expect(useFocusTimerStore.getState().selectedTarget).toEqual({ type: "note", id: "note-1" });
    });

    it("does not prompt when the run is idle", () => {
      render(<FocusWorkspace userId={userId} />);
      fireEvent.click(screen.getByText("My Note"));
      fireEvent.click(screen.getByText("Gym"));
      expect(screen.queryByRole("alertdialog")).toBeNull();
      expect(useFocusTimerStore.getState().selectedTarget).toEqual({ type: "task", id: "task-1" });
    });
  });

  it("keeps the failed completion bound and retries the same row without a duplicate", async () => {
    supabaseUpsert.mockResolvedValueOnce({ error: { message: "network" } });
    vi.setSystemTime(new Date("2026-06-15T23:58:00Z"));
    render(<FocusWorkspace userId={userId} />);
    fireEvent.click(screen.getByText("My Note"));
    fireEvent.click(screen.getByText("Start focus"));
    await act(async () => {
      vi.advanceTimersByTime(25 * 60 * 1000 + 500);
    });
    expect(screen.getByText("Session save not confirmed")).toBeInTheDocument();
    const first = supabaseUpsert.mock.calls[0][0];
    expect(first.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(first.completed_at).toBe("2026-06-16T00:23:00.000Z");

    // A later preference change and a later clock must not alter the retry.
    fireEvent.click(screen.getByRole("button", { name: /45 min/ }));
    await act(async () => {
      vi.advanceTimersByTime(10 * 60 * 1000);
    });
    // The retry re-sends the same row; ignoreDuplicates makes it a no-op if the first committed.
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Retry saving session" }));
    });
    expect(supabaseUpsert).toHaveBeenCalledTimes(2);
    expect(supabaseUpsert.mock.calls[1][0]).toEqual(first);
    expect(screen.getByText("Session recorded")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry saving session" })).toBeNull();
    expect(awardXP).toHaveBeenCalledTimes(1);
  });

  describe("a run owned by another tab", () => {
    it("follows read-only: cannot pause, reset or complete, and never records", async () => {
      useFocusTimerStore.getState().start({
        selectedTarget: { type: "note", id: "note-1" },
        sessionLength: 30,
      });
      claimFocusLease(useFocusTimerStore.getState().runId, Date.now(), "tab-a");
      render(<FocusWorkspace userId={userId} />);

      expect(screen.getByRole("button", { name: "Running in another tab" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Reset" })).toBeDisabled();
      expect(screen.getByRole("button", { name: /45 min/ })).toBeDisabled();

      await act(async () => {
        vi.advanceTimersByTime(40_000); // inside the lease TTL
      });
      // The owning tab completes the run; this one never claims it.
      expect(useFocusTimerStore.getState().status).toBe("running");
      expect(supabaseUpsert).not.toHaveBeenCalled();
      expect(awardXP).not.toHaveBeenCalled();
    });

    it("takes over explicitly and then completes exactly once", async () => {
      useFocusTimerStore.getState().start({
        selectedTarget: { type: "note", id: "note-1" },
        sessionLength: 25 * 60,
      });
      claimFocusLease(useFocusTimerStore.getState().runId, Date.now(), "tab-a");
      render(<FocusWorkspace userId={userId} />);

      fireEvent.click(screen.getByRole("button", { name: "Take over here" }));
      expect(screen.getByRole("button", { name: "Pause" })).not.toBeDisabled();
      await act(async () => {
        vi.advanceTimersByTime(25 * 60 * 1000 + 1000);
      });
      expect(useFocusTimerStore.getState().status).toBe("complete");
      expect(supabaseUpsert).toHaveBeenCalledTimes(1);
      expect(awardXP).toHaveBeenCalledTimes(1);
    });
  });

  describe("custom duration validation", () => {
    const enter = (value: string) => {
      const input = screen.getByRole("textbox", { name: "Custom duration" });
      fireEvent.change(input, { target: { value } });
      return input;
    };

    it.each(["1.5", "-5", "999", "0", "abc"])(
      "rejects %s with an associated error and leaves the timer unchanged",
      (value) => {
        render(<FocusWorkspace userId={userId} />);
        const input = enter(value);
        fireEvent.submit(input.closest("form")!);

        expect(screen.getByText("25:00")).toBeInTheDocument();
        const alert = screen.getByRole("alert");
        expect(input).toHaveAttribute("aria-invalid", "true");
        expect(input.getAttribute("aria-describedby")).toContain(alert.id);
        expect((input as HTMLInputElement).value).toBe(value);
      },
    );

    it("applies a valid whole-minute value", () => {
      render(<FocusWorkspace userId={userId} />);
      const input = enter("2");
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      fireEvent.submit(input.closest("form")!);
      expect(screen.getByText("02:00")).toBeInTheDocument();
      expect((input as HTMLInputElement).value).toBe("");
    });

    it("states the supported range", () => {
      render(<FocusWorkspace userId={userId} />);
      expect(screen.getByText(/whole minutes, 1–180/)).toBeInTheDocument();
    });
  });

  it("holds a Today handoff until tasks load, then applies it once", () => {
    taskLoad.loading = true;
    useTodayPlanStore.getState().setPendingFocusTaskId("task-1");
    const view = render(<FocusWorkspace userId={userId} />);
    expect(useTodayPlanStore.getState().pendingFocusTaskId).toBe("task-1");
    expect(toast.info).not.toHaveBeenCalled();

    taskLoad.loading = false;
    view.rerender(<FocusWorkspace userId={userId} />);
    expect(useFocusTimerStore.getState().selectedTarget).toEqual({ type: "task", id: "task-1" });
    expect(useTodayPlanStore.getState().pendingFocusTaskId).toBeNull();
    expect(screen.getByRole("heading", { name: "Gym" })).toBeInTheDocument();
  });

  it("says a handed-off task is unavailable once loading settles without it", () => {
    useTodayPlanStore.getState().setPendingFocusTaskId("gone");
    render(<FocusWorkspace userId={userId} />);
    expect(toast.info).toHaveBeenCalledWith(expect.stringContaining("no longer available"));
    expect(useTodayPlanStore.getState().pendingFocusTaskId).toBeNull();
    expect(useFocusTimerStore.getState().selectedTarget).toBeNull();
  });

  it("clears an idle target without touching the record, and never offers it for a live run", () => {
    render(<FocusWorkspace userId={userId} />);
    expect(screen.queryByRole("button", { name: "Clear target" })).toBeNull();
    fireEvent.click(screen.getByText("Gym"));
    fireEvent.click(screen.getByRole("button", { name: "Clear target" }));
    expect(useFocusTimerStore.getState().selectedTarget).toBeNull();
    expect(screen.getByRole("button", { name: "Start focus" })).toBeDisabled();
    expect(screen.getByText("Gym")).toBeInTheDocument();
    expect(completeTaskMock).not.toHaveBeenCalled();
    expect(markTaskDoneMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText("Gym"));
    fireEvent.click(screen.getByText("Start focus"));
    expect(screen.queryByRole("button", { name: "Clear target" })).toBeNull();
  });

  it("states XP eligibility for the chosen length before starting", () => {
    render(<FocusWorkspace userId={userId} />);
    expect(screen.getByRole("button", { name: /15 min.*no XP/ })).toBeEnabled();
    expect(screen.getByRole("button", { name: /45 min/ })).not.toHaveTextContent("no XP");
    expect(screen.getByText(/eligible for completion XP/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /15 min/ }));
    expect(screen.getByText(/recorded but earn no completion XP/)).toBeInTheDocument();
  });

  it("confirms a reset only once time has elapsed, and cancelling keeps the run", async () => {
    render(<FocusWorkspace userId={userId} />);
    fireEvent.click(screen.getByText("My Note"));
    fireEvent.click(screen.getByText("Start focus"));
    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(useFocusTimerStore.getState().status).toBe("idle");

    fireEvent.click(screen.getByText("Start focus"));
    await act(async () => {
      vi.advanceTimersByTime(5 * 60 * 1000);
    });
    const before = useFocusTimerStore.getState();
    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(screen.getByRole("alertdialog")).toHaveTextContent("discards 05:00");
    fireEvent.click(screen.getByRole("button", { name: "Keep working" }));
    expect(useFocusTimerStore.getState()).toMatchObject({
      status: "running",
      runId: before.runId,
      deadlineMs: before.deadlineMs,
    });
    expect(screen.getByText("20:00")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    fireEvent.click(screen.getByRole("button", { name: "Discard run" }));
    expect(useFocusTimerStore.getState().status).toBe("idle");
    expect(screen.getByText("25:00")).toBeInTheDocument();
    expect(supabaseUpsert).not.toHaveBeenCalled();
  });

  it("resolves a typed but unapplied custom duration before starting", () => {
    render(<FocusWorkspace userId={userId} />);
    fireEvent.click(screen.getByText("My Note"));
    const input = screen.getByRole("textbox", { name: "Custom duration" });
    const start = () => fireEvent.click(screen.getByRole("button", { name: "Start focus" }));
    fireEvent.change(input, { target: { value: "35" } });
    expect(screen.getByText(/35 min typed, not applied yet/)).toBeInTheDocument();

    start();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(useFocusTimerStore.getState().status).toBe("idle");

    start();
    fireEvent.click(screen.getByRole("button", { name: "Start 25 min instead" }));
    expect(useFocusTimerStore.getState()).toMatchObject({ status: "running", sessionLength: 25 * 60 });
    expect(input).toHaveValue("");

    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    fireEvent.change(input, { target: { value: "35" } });
    start();
    fireEvent.click(screen.getByRole("button", { name: "Start 35 min" }));
    expect(useFocusTimerStore.getState()).toMatchObject({ status: "running", sessionLength: 35 * 60 });
  });

  it("starts without a prompt once the custom duration is applied", () => {
    render(<FocusWorkspace userId={userId} />);
    fireEvent.click(screen.getByText("My Note"));
    const input = screen.getByRole("textbox", { name: "Custom duration" });
    fireEvent.change(input, { target: { value: "35" } });
    fireEvent.submit(input.closest("form")!);
    fireEvent.click(screen.getByRole("button", { name: "Start focus" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(useFocusTimerStore.getState()).toMatchObject({ status: "running", sessionLength: 35 * 60 });
  });

  it("keeps the finished length on the receipt when the next run is changed", async () => {
    render(<FocusWorkspace userId={userId} />);
    fireEvent.click(screen.getByText("My Note"));
    fireEvent.click(screen.getByText("Start focus"));
    await act(async () => {
      vi.advanceTimersByTime(25 * 60 * 1000 + 1000);
    });

    fireEvent.click(screen.getByRole("button", { name: /60 min/ }));
    expect(screen.getByText(/25 MIN · XP not confirmed/)).toBeInTheDocument();
    expect(screen.getByText(/Next run: 60 min. The finished 25-minute run/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Start focus" }));
    expect(useFocusTimerStore.getState()).toMatchObject({ status: "running", sessionLength: 60 * 60 });
  });

  it("finishes early with the active minutes, leaving out the pause and the preset", async () => {
    render(<FocusWorkspace userId={userId} />);
    fireEvent.click(screen.getByText("My Note"));
    fireEvent.click(screen.getByRole("button", { name: /45 min/ }));
    fireEvent.click(screen.getByText("Start focus"));
    expect(screen.getByRole("button", { name: "Finish early" })).toBeDisabled();
    const run = (minutes: number) =>
      act(async () => {
        vi.advanceTimersByTime(minutes * 60 * 1000);
      });
    await run(18);
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    await run(10);
    fireEvent.click(screen.getByRole("button", { name: "Finish early" }));
    expect(screen.getByRole("alertdialog")).toHaveTextContent("Records 18 min");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Finish and record" }));
    });

    expect(supabaseUpsert).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ duration_seconds: 18 * 60 }),
      expect.anything(),
    );
    expect(awardXP).not.toHaveBeenCalled();
    expect(playTimerCompleteSound).not.toHaveBeenCalled();
    expect(screen.getByText(/18 MIN of 45/)).toBeInTheDocument();
    expect(useFocusTimerStore.getState().completeRun(true)).toBeNull();
    await run(30);
    expect(supabaseUpsert).toHaveBeenCalledTimes(1);
  });

  it("awards an early finish of 25 minutes or more exactly once, keyed by run", async () => {
    render(<FocusWorkspace userId={userId} />);
    fireEvent.click(screen.getByText("My Note"));
    fireEvent.click(screen.getByRole("button", { name: /60 min/ }));
    fireEvent.click(screen.getByText("Start focus"));
    const { runId } = useFocusTimerStore.getState();
    await act(async () => {
      vi.advanceTimersByTime(30 * 60 * 1000);
    });
    fireEvent.click(screen.getByRole("button", { name: "Finish early" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Finish and record" }));
    });
    await act(async () => {
      vi.advanceTimersByTime(60 * 60 * 1000);
    });
    expect(awardXP).toHaveBeenCalledExactlyOnceWith(userId, 60, "complete_focus_session", {
      durationMinutes: 30,
      idempotencyKey: `focus:${userId}:${runId}`,
    });
    expect(supabaseUpsert).toHaveBeenCalledTimes(1);
  });
});
