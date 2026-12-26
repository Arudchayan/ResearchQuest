import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { toast } from "sonner";
import {
  hasSupabaseConfig,
  isDemoMode,
  supabase,
} from "./lib/supabase";
import {
  DEMO_FIRST_RUN_PATH,
  ensureDemoFirstRunPath,
  markDemoWorkspaceEntered,
} from "./lib/demoData";
import { useShallow } from "zustand/react/shallow";
import { useAppStore } from "./store/appStore";
import { useLibraryStore } from "./store/libraryStore";
import { useShellStore } from "./store/shellStore";
import { useTopicsStore } from "./store/topicsStore";
import { useTasksStore } from "./store/tasksStore";
import { useRouteLookupStore } from "./store/routeLookupStore";
import { useGamificationStore } from "./store/gamificationStore";
import { AppShell } from "./components/layout/v2/AppShell";
import { CommandPalette } from "./components/layout/CommandPalette";
import { AppLoadingSkeleton } from "./components/ui/Skeleton";
import { StaleBanner } from "./components/layout/StaleBanner";
import { ViewBoundary } from "./components/ErrorBoundary";
import { UnsavedNotice } from "./components/layout/UnsavedNotice";
import { AlertCircle, Home } from "lucide-react";
import type { User } from "@supabase/supabase-js";
import { useTopics } from "./hooks/useTopics";
import { useDataSync } from "./hooks/useDataSync";
import { selectLibraryItem, type LibraryResource } from "./lib/libraryQueries";
import { isDeletedAccount, isKnownDeletedAccount, trimListCache } from "./lib/idbCache";
import { SignOut } from "./components/auth/SignOut";
import { bindFocusAccount } from "./components/focus/focusUtils";
import { sortByUpdatedAt } from "./utils/sort";
import { forgetAccount, onAccountChange } from "./lib/accountState";
import { resumeKeptEdits } from "./lib/rowSaves";
import { ROW_TABLES } from "./lib/rowTables";
import { sortTasksByDueDate } from "./utils/taskOrder";
import { useDocumentTitle } from "./lib/documentTitle";
import { AuthScreen } from "./components/auth/AuthScreen";
import {
  ProfileStartupScreen,
  type ProfileStartupIssue,
} from "./components/auth/ProfileStartupScreen";
import { SupabaseConfigErrorScreen } from "./components/auth/SupabaseConfigErrorScreen";
import { TooltipProvider } from "./components/ui/tooltip";
import {
  parseRoute,
  selectEntityForRoute,
} from "./lib/router";
import {
  isSameAuthIdentity,
  shouldBlockShellForAuthEvent,
} from "./lib/authBootstrap";
import {
  navigateToView,
  subscribeSoftNavigation,
} from "./lib/softNavigation";
import { useFocusHydrateEpoch } from "./components/focus/focusSessionGuard";
import { prefetchPlanChunks } from "./lib/prefetchChunks";
import { KeepAlivePanes } from "./components/layout/KeepAlivePanes";
import { KeepAliveRecoveryContext } from "./components/layout/KeepAliveRecoveryContext";
import { lazyWithReload } from "./lib/lazyWithReload";

// Messages name records, and Undo would act on them.
onAccountChange(() => toast.dismiss());

function redirectDemoHomeIfNeeded(): boolean {
  return ensureDemoFirstRunPath(isDemoMode);
}

const DashboardLazy = lazyWithReload(() =>
  import("./components/dashboard/Dashboard").then((module) => ({
    default: module.Dashboard,
  })),
);

const InsightsView = lazyWithReload(() => import("./components/insights/InsightsView"));

const NotesView = lazyWithReload(() =>
  import("./components/notes/NotesView").then((module) => ({
    default: module.NotesView,
  })),
);

const PapersView = lazyWithReload(() =>
  import("./components/papers/PapersView").then((module) => ({
    default: module.PapersView,
  })),
);

const IdeasBoard = lazyWithReload(() =>
  import("./components/ideas/IdeasBoard").then((module) => ({
    default: module.IdeasBoard,
  })),
);

const TopicsView = lazyWithReload(() =>
  import("./components/topics/TopicsView").then((module) => ({
    default: module.TopicsView,
  })),
);

const TaskManager = lazyWithReload(() =>
  import("./components/tasks/TaskManager").then((module) => ({
    default: module.TaskManager,
  })),
);

const FocusWorkspace = lazyWithReload(() =>
  import("./components/focus/FocusWorkspace").then((module) => ({
    default: module.FocusWorkspace,
  })),
);

const FeedsView = lazyWithReload(() =>
  import("./components/feeds/FeedsView").then((module) => ({
    default: module.FeedsView,
  })),
);

const ShortcutsDialog = lazyWithReload(() =>
  import("./components/layout/ShortcutsDialog").then((module) => ({
    default: module.ShortcutsDialog,
  })),
);

const ToasterLazy = lazyWithReload(() =>
  import("sonner").then((module) => ({ default: module.Toaster })),
);

function RouteLoadingFallback() {
  return (
    <div data-route-loading className="flex h-full min-h-[320px] items-center justify-center px-6 py-10 text-sm text-text-secondary">
      Loading view…
    </div>
  );
}

function hasTestUser(): boolean {
  return typeof window !== "undefined" && Boolean((window as any).__TEST_USER__);
}

function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileIssue, setProfileIssue] = useState<ProfileStartupIssue | null>(null);
  const [profileAttempt, setProfileAttempt] = useState(0);
  const [signingOut, setSigningOut] = useState(false);
  const [userId, setUserId] = useState<string | undefined>(undefined);
  const [pendingPath, setPendingPath] = useState<string | null>(null);
  const [routePathname, setRoutePathname] = useState(() =>
    typeof window === "undefined" ? "/" : window.location.pathname,
  );
  // Shell-only subscription: entity arrays live in AppDataOwners so list
  // mutations do not re-render AppShell + the lazy view tree.
  const { setUser: setUserProfile, currentView, setCurrentView, effectiveTheme } = useAppStore(
    useShallow((state) => ({
      setUser: state.setUser,
      currentView: state.currentView,
      setCurrentView: state.setCurrentView,
      effectiveTheme: state.effectiveTheme,
    })),
  );
  const hydrateGamification = useGamificationStore(
    (state) => state.hydrateFromProfile,
  );
  const focusHydrateEpoch = useFocusHydrateEpoch();

  useEffect(() => {
    prefetchPlanChunks();
  }, []);

  // Latest identity announced by getSession() or an auth event. The bootstrap
  // lookup and the subscription can finish in either order; the newest
  // announcement is authoritative.
  const userRef = useRef<User | null>(null);
  const authEventSeenRef = useRef(false);

  useEffect(() => {
    if (typeof window !== 'undefined' && (window as any).__TEST_USER__) {
      setUser((window as any).__TEST_USER__)
      setUserId((window as any).__TEST_USER__.id)
      setLoading(false)
      ;(window as any).__APP_STORE__ = useAppStore
      return
    }

    if (!hasSupabaseConfig) {
      setLoading(false);
      return;
    }

    let disposed = false;

    let lastAccount: string | undefined;

    // Apply an announced identity. Returns early for the same account so the
    // mounted workspace (route, drafts, open editors) is left alone; only a
    // real account change starts a fresh profile load and workspace.
    const applyIdentity = (nextUser: User | null, blockShell: boolean) => {
      const current = userRef.current;
      // Before any render for this identity, and also when nobody is signed in.
      bindFocusAccount(nextUser?.id);
      if (isSameAuthIdentity(current, nextUser)) return;
      userRef.current = nextUser;
      if (current?.id !== nextUser?.id) {
        // The old workspace closes first, so its editors put unsaved text away
        // under their own account, and nothing of it is left to show the next.
        flushSync(() => {
          setUser(null);
          setUserId(undefined);
          setSigningOut(false);
        });
        forgetAccount();
        // Whoever returns finds the page they left; someone else starts afresh.
        if (nextUser && lastAccount && nextUser.id !== lastAccount) {
          setPendingPath(null);
          navigateToView("dashboard", "/");
        }
        lastAccount = nextUser?.id ?? lastAccount;
      }
      setUser(nextUser);
      setUserId(nextUser?.id);
      if (current?.id === nextUser?.id) return; // same account, e.g. email change
      if (blockShell) setProfileLoading(Boolean(nextUser));
    };

    // Check active sessions
    supabase.auth
      .getSession()
      .then(({ data: { session } }) => {
        // An auth event already reported newer state (including sign-out).
        if (disposed || authEventSeenRef.current) return;
        applyIdentity(session?.user ?? null, true);
      })
      .finally(() => {
        if (!disposed) setLoading(false);
      });

    // Listen for auth changes
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      authEventSeenRef.current = true;
      // The event is confirmed identity; no need to keep waiting on getSession().
      setLoading(false);
      // TOKEN_REFRESHED (browser tab focus / token rotation) must not tear
      // down AppShell — that remount looks like a full page refresh.
      applyIdentity(session?.user ?? null, shouldBlockShellForAuthEvent(event));
    });

    return () => {
      disposed = true;
      subscription.unsubscribe();
    };
  }, []);

  const profileUserId = user?.id;
  useEffect(() => {
    // `cancelled` ties every profile result to the account that requested it:
    // a response that lands after sign-out or an account switch is ignored.
    let cancelled = false;
    async function loadProfile() {
      if (profileUserId) {
        setProfileIssue(null);
        let issue: ProfileStartupIssue | null = null;
        try {
          const { data, error } = await supabase
            .from("user_profiles")
            .select("*")
            .eq("id", profileUserId)
            .single();
          if (cancelled) return;
          if (data) {
            setUserProfile(data);
            hydrateGamification(data);
            void trimListCache(profileUserId);
          } else if (!error || error.code === "PGRST116") {
            issue = "missing";
          } else {
            issue = "error";
          }
        } catch {
          if (cancelled) return;
          issue = "error";
        }
        if (issue) setUserProfile(null);
        setProfileIssue(issue);
        setProfileLoading(false);
      } else {
        setUserProfile(null);
        hydrateGamification({
          streak_freeze_tokens: 0,
          rest_days: 0,
          active_boost: null,
        });
        setProfileIssue(null);
        setProfileLoading(false);
      }
    }
    void loadProfile();
    return () => {
      cancelled = true;
    };
  }, [profileUserId, profileAttempt, setUserProfile, hydrateGamification]);

  const retryProfile = useCallback(() => {
    setProfileIssue(null);
    setProfileLoading(true);
    setProfileAttempt((n) => n + 1);
  }, []);

  // -- Route error recovery state --

  const [routeError, setRouteError] = useState<string | null>(() =>
    typeof window !== "undefined" && !parseRoute(window.location.pathname).isValid ? "not-found" : null,
  );

  // Save deep-link target path before redirecting unauthenticated user to auth screen
  useEffect(() => {
    if (!loading && !user) {
      const route = parseRoute(window.location.pathname);
      if (route.isValid && route.view !== "dashboard") {
        setPendingPath(`${window.location.pathname}${window.location.search}${window.location.hash}`);
      }
    }
  }, [loading, user]);

  // After sign-in, navigate to the saved deep-link path
  useEffect(() => {
    if (user && pendingPath) {
      const route = parseRoute(new URL(pendingPath, window.location.origin).pathname);
      navigateToView(route.isValid && route.view ? route.view : "dashboard", pendingPath);
      setPendingPath(null);
    }
  }, [user, pendingPath]);

  // URL-based routing — initial load, back/forward, soft link clicks, recovery
  useEffect(() => {
    // Demo first-run: never leave a stranger on `/` / dashboard.
    redirectDemoHomeIfNeeded();

    const applyPath = (pathname: string, { enforceDemoHome = false } = {}) => {
      if (enforceDemoHome) {
        redirectDemoHomeIfNeeded();
      }
      const activePathname = enforceDemoHome ? window.location.pathname : pathname;
      setRoutePathname(activePathname);
      const route = parseRoute(activePathname);

      if (route.isValid && route.view) {
        setCurrentView(route.view);
        setRouteError(null);
      } else {
        // Deliberate recovery contract: show the URL the user typed (don't
        // silently replace) and present a recovery UI instead.
        setRouteError("not-found");
      }
      useAppStore.getState().setIsMobileSidebarOpen(false);
    };

    const handlePopState = () => {
      // Back/forward to bare `/` in demo should recover to the first-run topic.
      applyPath(window.location.pathname, { enforceDemoHome: true });
    };

    const handleSoftNav = (path: string) => {
      // Soft clicks intentionally allow `/` (dashboard) even in demo mode.
      let pathname = path;
      try {
        pathname = new URL(path, window.location.origin).pathname;
      } catch {
        pathname = path.split("?")[0]?.split("#")[0] || path;
      }
      if (isDemoMode && pathname !== DEMO_FIRST_RUN_PATH) {
        markDemoWorkspaceEntered();
      }
      applyPath(pathname);
    };

    applyPath(window.location.pathname, { enforceDemoHome: true });
    window.addEventListener("popstate", handlePopState);
    const unsubscribeSoft = subscribeSoftNavigation(handleSoftNav);
    return () => {
      window.removeEventListener("popstate", handlePopState);
      unsubscribeSoft();
    };
  }, [setCurrentView]);

  // Focus main content on navigation change, but only for keyboard users:
  // an unconditional focus() on every view change yanks focus away from
  // pointer/touch users mid-task.
  const lastInputWasKeyboardRef = useRef(false);
  useEffect(() => {
    const markKeyboard = () => {
      lastInputWasKeyboardRef.current = true;
    };
    const markPointer = () => {
      lastInputWasKeyboardRef.current = false;
    };
    window.addEventListener("keydown", markKeyboard, true);
    window.addEventListener("mousedown", markPointer, true);
    window.addEventListener("touchstart", markPointer, true);
    return () => {
      window.removeEventListener("keydown", markKeyboard, true);
      window.removeEventListener("mousedown", markPointer, true);
      window.removeEventListener("touchstart", markPointer, true);
    };
  }, []);

  const recoveryPath = routeError ? routePathname : null;
  useEffect(() => {
    if (!lastInputWasKeyboardRef.current) return;
    document.getElementById("main-content")?.focus({ preventScroll: true });
  }, [currentView, recoveryPath]);

  // Name the current destination in the tab and history menu (#1534). The
  // sign-in screen keeps the static index.html title.
  useDocumentTitle(currentView, routeError, isDemoMode || Boolean(user));

  if (!hasSupabaseConfig) {
    return <SupabaseConfigErrorScreen />;
  }

  // First-run door must not wait on auth hydrate — the demo CTA has to be
  // clickable on first paint, not after getSession() resolves.
  if (!isDemoMode && !user) {
    return <AuthScreen />;
  }

  if (loading || profileLoading) {
    return <AppLoadingSkeleton />;
  }

  if (!user) {
    return <AuthScreen />;
  }

  if (profileIssue && !isDemoMode && !hasTestUser()) {
    return (
      <>
        <ProfileStartupScreen
          issue={profileIssue}
          userId={user.id}
          onRetry={retryProfile}
          onSignOut={() => setSigningOut(true)}
        />
        {signingOut && <SignOut userId={user.id} onStay={() => setSigningOut(false)} />}
      </>
    );
  }

  // Route content is rendered bare: AppShell's <main> is the single page-scroll
  // owner, and each view owns its own wrapper (split-pane views keep h-full
  // with internal scroll regions; page-scroll views normalize to
  // `p-4 sm:p-6 lg:p-8` with a per-view max-w). Do not add padding or
  // overflow wrappers here — they create double gutters and nested scrollers.
  // TopicsView already owns the full-height handoff for its list/detail
  // split panes; an extra wrapper would break that handoff.
  const routeContent = routeError ? (
    <div className="flex h-full min-h-[320px] items-center justify-center p-6">
      <div className="min-w-0 max-w-md text-center">
        <div className="mb-4 inline-flex h-12 w-12 items-center justify-center rounded-full bg-destructive-bg">
          <AlertCircle className="h-6 w-6 text-destructive" aria-hidden="true" />
        </div>
        <h1 className="mb-2 text-xl font-bold text-text-primary">Page Not Found</h1>
        <p className="mb-6 break-words text-text-secondary">
          The page "<span className="font-mono text-text-primary break-all">{routePathname}</span>" doesn't exist.
          Choose another destination from the workspace navigation.
        </p>
        <button
          onClick={() => navigateToView("dashboard")}
          className="inline-flex items-center gap-2 rounded-md bg-primary-500 px-4 py-2 text-bg-base transition-colors hover:bg-primary-600 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
        >
          <Home className="h-4 w-4" aria-hidden="true" />
          Go Home
        </button>
      </div>
    </div>
  ) : currentView === "dashboard" ? (
      <DashboardLazy />
    ) : currentView === "insights" ? (
      <InsightsView owner={userId} />
    ) : currentView === "notes" || currentView === "focus" ? null : currentView === "papers" ? (
      <PapersView />
    ) : currentView === "ideas" ? (
      <IdeasBoard />
    ) : currentView === "topics" ? (
      <TopicsView />
    ) : currentView === "tasks" ? (
      <TaskManager />
    ) : currentView === "feeds" ? (
      <FeedsView />
    ) : null;

  return (
    <div className="min-h-screen bg-bg-base text-text-primary selection:bg-primary-500 selection:text-bg-base">
      <TooltipProvider delayDuration={300}>
        <CommandPalette />
        <Suspense fallback={null}>
          <ShortcutsDialog />
        </Suspense>

        <Suspense fallback={null}>
          <ToasterLazy
            // "KeyNone" is not a valid key; disables sonner's hotkey (empty array would match every keydown)
            hotkey={["KeyNone"]}
            // Bottom, so toasts never cover the close/back actions in dialog and panel headers.
            position="bottom-center"
            richColors
            expand={false}
            duration={2500}
            // --toast-bottom (index.css) keeps toasts above the mobile tab bar.
            offset={{ bottom: "var(--toast-bottom)" }}
            mobileOffset={{ bottom: "var(--toast-bottom)" }}
            visibleToasts={3}
            theme={effectiveTheme}
            closeButton
            toastOptions={{ duration: 2500 }}
          />
        </Suspense>

        <AppDataOwners userId={userId} currentView={currentView} pathname={routePathname} />
        <AppShell recoveringRoute={Boolean(routeError)}>
          {!routeError && <StaleBanner currentView={currentView} />}
          <UnsavedNotice currentView={currentView} />
          <KeepAliveRecoveryContext.Provider value={Boolean(routeError)}>
            <KeepAlivePanes
              currentView={routeError ? "route-recovery" : currentView}
              notes={<ViewBoundary><NotesView /></ViewBoundary>}
              focus={<ViewBoundary><FocusWorkspace key={`${userId}:${focusHydrateEpoch}`} userId={userId} /></ViewBoundary>}
            />
          </KeepAliveRecoveryContext.Provider>
          <ViewBoundary key={currentView}>
            <Suspense fallback={<RouteLoadingFallback />}>
              {routeContent}
            </Suspense>
          </ViewBoundary>
        </AppShell>
      </TooltipProvider>
    </div>
  );
}

/** Owns sync/CRUD hooks and deep-link hydration without subscribing App to entity arrays. */
function AppDataOwners({
  userId,
  currentView,
  pathname,
}: {
  userId: string | undefined;
  currentView: string;
  pathname: string;
}) {
  useDataSync(userId);
  useTopics(userId, { owner: true });
  useEffect(() => {
    if (userId) resumeKeptEdits(userId, ROW_TABLES);
  }, [userId]);

  const notesLoading = useLibraryStore((state) => state.notesLoading);
  const papersLoading = useLibraryStore((state) => state.papersLoading);
  const ideasLoading = useLibraryStore((state) => state.ideasLoading);
  const topicsLoading = useTopicsStore((state) => state.topicsLoading);
  const tasksLoading = useTasksStore((state) => state.tasksLoading);
  // A failed copied-link read surfaces as the collection's sync error; Retry
  // or a later successful refresh clears it, which re-runs the lookup.
  const librarySyncState = useShellStore(({ dataSyncErrors: errors, dataSyncRetryCounters: retries }) =>
    `${!errors.tasks}:${retries.tasks}:${!errors.notes}:${retries.notes}:${!errors.papers}:${retries.papers}:${!errors.ideas}:${retries.ideas}`);

  const coldLinkRead = useRef<{
    key: string;
    request: Promise<{ data: unknown; error: unknown; status?: number }>;
    applied: boolean;
  } | null>(null);

  useEffect(() => {
    const key = JSON.stringify([userId, pathname]);
    if (coldLinkRead.current?.key !== key) {
      coldLinkRead.current = null;
      useRouteLookupStore.getState().setUnavailable(null);
    }
    if (!userId) return;

    const route = parseRoute(pathname);
    if (route.isValid && route.view === "topics" && !route.itemId) {
      useAppStore.getState().setSelectedTopic(null);
      return;
    }
    if (!route.isValid || !route.itemId) return;

    const state = useAppStore.getState();
    const id = route.itemId;
    const ownerId = userId;
    // A single owner-scoped read keeps copied links useful without making
    // every workspace startup fetch older library pages.
    let cancelled = false;
    function resolveOlder<T extends { id: string; user_id: string; updated_at: string }>(
      resource: LibraryResource,
      loading: boolean,
      getItems: () => T[],
      getSelected: () => T | null,
      setItems: (items: T[]) => void,
      setSelected: (item: T | null) => void,
    ): boolean {
      if (isKnownDeletedAccount(ownerId)) return true;
      if (loading || getItems().some((row) => row.id === id)) return false;
      const selected = getSelected();
      if (selected?.id === id && selected.user_id === ownerId) return true;
      if (useShellStore.getState().dataSyncErrors[resource]) return false;
      // Already answered for this link: keep whatever the reader opened since.
      if (coldLinkRead.current?.applied) return true;
      if (selected) setSelected(null);
      // Other collections may finish loading while this read is in flight.
      // Share this request across those effect passes, including a null result.
      const lookup = coldLinkRead.current ?? {
        key,
        request: Promise.resolve(selectLibraryItem<T>(resource, ownerId, id)),
        applied: false,
      };
      coldLinkRead.current = lookup;
      const isCurrent = () => !cancelled && coldLinkRead.current === lookup &&
        window.location.pathname === pathname && useAppStore.getState().user?.id === ownerId &&
        !isKnownDeletedAccount(ownerId);
      const unavailable = () => {
        lookup.applied = true;
        useRouteLookupStore.getState().setUnavailable({ resource, id });
      };
      // Do not cache a failed read under this route: surface it with Retry.
      const fail = () => {
        if (!isCurrent()) return;
        coldLinkRead.current = null;
        useShellStore.getState().setDataSyncError(
          resource,
          `Couldn't open the linked ${resource.slice(0, -1)}.`,
        );
      };
      void lookup.request.then(async ({ data: row, error, status }) => {
        if (!isCurrent() || lookup.applied) return;
        if (error) {
          // A denied or missing row is not a connection failure.
          if (status === 401 || status === 403 || status === 404) return unavailable();
          return fail();
        }
        const data = row as T | null; // The key includes the path's resource and row ID.
        if (!data || data.id !== id || data.user_id !== ownerId) return unavailable();
        if (await isDeletedAccount(ownerId)) return;
        const selectedNow = getSelected();
        if (!isCurrent() || lookup.applied || (selectedNow && selectedNow.id !== id)) return;
        lookup.applied = true;
        const items = getItems();
        const loaded = items.find((row) => row.id === id);
        if (!loaded) setItems(sortByUpdatedAt([...items, data]));
        setSelected(loaded ?? data);
      }, fail);
      return true;
    }

    const libraryStore = useLibraryStore.getState;
    const handled = route.view === "notes" ? resolveOlder(
      "notes", state.notesLoading, () => libraryStore().notes,
      () => libraryStore().selectedNote, state.setNotes, state.setSelectedNote,
    ) : route.view === "papers" ? resolveOlder(
      "papers", state.papersLoading, () => libraryStore().papers,
      () => libraryStore().selectedPaper, state.setPapers, state.setSelectedPaper,
    ) : route.view === "ideas" ? resolveOlder(
      "ideas", state.ideasLoading, () => libraryStore().ideas,
      () => libraryStore().selectedIdea, state.setIdeas, state.setSelectedIdea,
    ) : route.view === "tasks" ? resolveOlder(
      "tasks", state.tasksLoading, () => useTasksStore.getState().tasks,
      () => useTasksStore.getState().selectedTask,
      (tasks) => state.setTasks(sortTasksByDueDate(tasks)), state.setSelectedTask,
    ) : false;
    if (handled) return () => { cancelled = true; };

    selectEntityForRoute(
      route,
      {
        papers: state.papers,
        papersLoading: state.papersLoading,
        selectedPaper: state.selectedPaper?.user_id === userId
          ? state.selectedPaper
          : null,
        ideas: state.ideas,
        ideasLoading: state.ideasLoading,
        notes: state.notes,
        notesLoading: state.notesLoading,
        topics: state.topics,
        topicsLoading: state.topicsLoading,
        tasks: state.tasks,
        tasksLoading: state.tasksLoading,
      },
      {
        setSelectedPaper: state.setSelectedPaper,
        setSelectedIdea: state.setSelectedIdea,
        setSelectedNote: state.setSelectedNote,
        setSelectedTopic: state.setSelectedTopic,
        setSelectedTask: state.setSelectedTask,
      },
    );
  }, [
    currentView,
    pathname,
    librarySyncState,
    ideasLoading,
    notesLoading,
    papersLoading,
    tasksLoading,
    topicsLoading,
    userId,
  ]);

  return null;
}

export default App;
