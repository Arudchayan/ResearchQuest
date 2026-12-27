import { Suspense, useCallback, useDeferredValue, useEffect, useRef, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";

import {
  ProfileStartupScreen,
  type ProfileStartupIssue,
} from "./components/auth/ProfileStartupScreen";
import { SignOut } from "./components/auth/SignOut";
import { ViewBoundary } from "./components/ErrorBoundary";
import { useFocusHydrateEpoch } from "./components/focus/focusSessionGuard";
import { CommandPalette } from "./components/layout/CommandPalette";
import { KeepAlivePanes } from "./components/layout/KeepAlivePanes";
import { KeepAliveRecoveryContext } from "./components/layout/KeepAliveRecoveryContext";
import { LeaveDialog } from "./components/layout/LeaveDialog";
import { StaleBanner } from "./components/layout/StaleBanner";
import { UnsavedNotice } from "./components/layout/UnsavedNotice";
import { WorkspaceLoading } from "./components/layout/WorkspaceLoading";
import { AppShell } from "./components/layout/v2/AppShell";
import { Button } from "./components/ui/button";
import { TooltipProvider } from "./components/ui/tooltip";
import { useDataSync } from "./hooks/useDataSync";
import { useTopics } from "./hooks/useTopics";
import { selectLibraryItem, type LibraryResource } from "./lib/libraryQueries";
import { onAccountChange } from "./lib/accountState";
import { useDocumentTitle } from "./lib/documentTitle";
import { isDeletedAccount, isKnownDeletedAccount, trimListCache } from "./lib/idbCache";
import { lazyOptional, lazyWithReload } from "./lib/lazyWithReload";
import { parseRoute, selectEntityForRoute, type AppView } from "./lib/router";
import { resumeKeptEdits } from "./lib/rowSaves";
import { ROW_TABLES } from "./lib/rowTables";
import { navigateToView, subscribeSoftNavigation } from "./lib/softNavigation";
import { supabase } from "./lib/supabase";
import { installViewPreloading, viewChunks } from "./lib/viewChunks";
import { useAppStore } from "./store/appStore";
import { useGamificationStore } from "./store/gamificationStore";
import { useLibraryStore } from "./store/libraryStore";
import { useRouteLookupStore } from "./store/routeLookupStore";
import { useShellStore } from "./store/shellStore";
import { useTasksStore } from "./store/tasksStore";
import { useTopicsStore } from "./store/topicsStore";
import { sortByUpdatedAt } from "./utils/sort";
import { sortTasksByDueDate } from "./utils/taskOrder";

const Dashboard = lazyWithReload(() => viewChunks.dashboard().then((m) => ({ default: m.Dashboard })));
const TaskManager = lazyWithReload(() => viewChunks.tasks().then((m) => ({ default: m.TaskManager })));
const FocusWorkspace = lazyWithReload(() => viewChunks.focus().then((m) => ({ default: m.FocusWorkspace })));
const PapersView = lazyWithReload(() => viewChunks.papers().then((m) => ({ default: m.PapersView })));
const NotesView = lazyWithReload(() => viewChunks.notes().then((m) => ({ default: m.NotesView })));
const IdeasBoard = lazyWithReload(() => viewChunks.ideas().then((m) => ({ default: m.IdeasBoard })));
const TopicsView = lazyWithReload(() => viewChunks.topics().then((m) => ({ default: m.TopicsView })));
const FeedsView = lazyWithReload(() => viewChunks.feeds().then((m) => ({ default: m.FeedsView })));
const InsightsView = lazyWithReload(viewChunks.insights);

const ShortcutsDialog = lazyOptional(() =>
  import("./components/layout/ShortcutsDialog").then((module) => ({
    default: module.ShortcutsDialog,
  })),
);

const AppToaster = lazyOptional(() => import("./components/ui/AppToaster"));

// Messages name records, and Undo would act on them.
onAccountChange(() => toast.dismiss());

function RouteLoadingFallback() {
  return (
    <p data-route-loading role="status" className="gutter py-4 text-text-secondary">Loading…</p>
  );
}

/**
 * Loads the signed-in person's profile. `ready` belongs to one account, so
 * nothing of the workspace is drawn for the next one with the last one's data.
 */
function useProfile(userId: string) {
  const setProfile = useAppStore((state) => state.setUser);
  const hydrateGamification = useGamificationStore((state) => state.hydrateFromProfile);
  const [settled, setSettled] = useState<{ userId: string; issue: ProfileStartupIssue | null } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    // A response that lands after sign-out or an account switch is ignored.
    let cancelled = false;
    void (async () => {
      let issue: ProfileStartupIssue | null = null;
      try {
        const { data, error } = await supabase.from("user_profiles").select("*").eq("id", userId).single();
        if (cancelled) return;
        if (data) {
          setProfile(data);
          hydrateGamification(data);
          void trimListCache(userId);
        } else {
          issue = !error || error.code === "PGRST116" ? "missing" : "error";
        }
      } catch {
        if (cancelled) return;
        issue = "error";
      }
      setSettled({ userId, issue });
    })();
    return () => {
      cancelled = true;
      setProfile(null);
      hydrateGamification({ streak_freeze_tokens: 0, rest_days: 0, active_boost: null });
    };
  }, [userId, attempt, setProfile, hydrateGamification]);

  const retry = useCallback(() => {
    setSettled(null);
    setAttempt((n) => n + 1);
  }, []);
  const ready = settled?.userId === userId;
  return { ready, issue: ready ? settled.issue : null, retry };
}

/** Everything behind the sign-in screen. */
export default function Workspace({ user }: { user: User }) {
  const { ready, issue, retry } = useProfile(user.id);
  const [signingOut, setSigningOut] = useState(false);
  if (!ready) return <WorkspaceLoading />;
  if (issue) {
    return (
      <>
        <ProfileStartupScreen
          issue={issue}
          userId={user.id}
          onRetry={retry}
          onSignOut={() => setSigningOut(true)}
        />
        {signingOut && <SignOut userId={user.id} onStay={() => setSigningOut(false)} />}
      </>
    );
  }
  return <WorkspaceViews key={user.id} userId={user.id} />;
}

function WorkspaceViews({ userId }: { userId: string }) {
  const [routePathname, setRoutePathname] = useState(() => window.location.pathname);
  // Entity arrays are left to AppDataOwners, so a change to a list does not
  // re-render the shell and the open view.
  const { currentView, setCurrentView, effectiveTheme } = useAppStore(
    useShallow((state) => ({
      currentView: state.currentView,
      setCurrentView: state.setCurrentView,
      effectiveTheme: state.effectiveTheme,
    })),
  );
  const focusHydrateEpoch = useFocusHydrateEpoch();
  const [routeError, setRouteError] = useState<string | null>(() =>
    parseRoute(window.location.pathname).isValid ? null : "not-found",
  );

  useEffect(() => installViewPreloading(), []);

  // The address and the navigation change at once. The view itself follows as a
  // transition: the old one stays until the new one is ready to draw, instead
  // of flashing a loading message that React then holds on screen for 300 ms.
  const destination: AppView | "not-found" = routeError ? "not-found" : currentView;
  const shown = useDeferredValue(destination);

  // The first load, back and forward, followed links, and recovery from an unknown address.
  useEffect(() => {
    const applyPath = (pathname: string) => {
      setRoutePathname(pathname);
      const route = parseRoute(pathname);

      if (route.isValid && route.view) {
        setCurrentView(route.view);
        setRouteError(null);
      } else {
        // Deliberate recovery contract: show the URL the user typed (don't
        // silently replace) and present a recovery UI instead.
        setRouteError("not-found");
      }
    };

    const handlePopState = () => {
      applyPath(window.location.pathname);
    };

    const handleSoftNav = (path: string) => {
      let pathname = path;
      try {
        pathname = new URL(path, window.location.origin).pathname;
      } catch {
        pathname = path.split("?")[0]?.split("#")[0] || path;
      }
      applyPath(pathname);
    };

    applyPath(window.location.pathname);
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
    // A record that opens with the view has already put focus on its title.
    if (document.activeElement?.matches("[data-view-heading]")) return;
    document.getElementById("main-content")?.focus({ preventScroll: true });
  }, [currentView, recoveryPath]);

  useDocumentTitle(currentView, routeError);

  // Rendered bare: AppShell's <main> scrolls, and each view brings its own
  // gutters. A wrapper here would break the full height that split views need.
  const routeContent = shown === "not-found" ? (
    <div className="gutter mx-auto max-w-md py-12">
      <h1 data-view-heading="" tabIndex={-1} className="text-view font-semibold">Page not found</h1>
      <p className="mb-4 mt-1 break-words text-text-secondary">
        Nothing lives at <span className="break-all font-mono text-text-primary">{routePathname}</span>.
      </p>
      <Button type="button" onClick={() => navigateToView("dashboard")}>Go to Today</Button>
    </div>
  ) : shown === "dashboard" ? <Dashboard />
    : shown === "tasks" ? <TaskManager />
    : shown === "papers" ? <PapersView />
    : shown === "ideas" ? <IdeasBoard />
    : shown === "topics" ? <TopicsView />
    : shown === "feeds" ? <FeedsView />
    : shown === "insights" ? <InsightsView owner={userId} />
    : null;

  return (
      <TooltipProvider delayDuration={300}>
        <CommandPalette />
        <LeaveDialog />
        <Suspense fallback={null}>
          <ShortcutsDialog />
        </Suspense>

        <Suspense fallback={null}>
          <AppToaster theme={effectiveTheme} />
        </Suspense>

        <AppDataOwners userId={userId} currentView={currentView} pathname={routePathname} />
        <AppShell
          recoveringRoute={Boolean(routeError)}
          busy={shown !== destination}
          notice={(
            <>
              {!routeError && <StaleBanner currentView={currentView} />}
              <UnsavedNotice currentView={currentView} />
            </>
          )}
        >
          <Suspense fallback={<RouteLoadingFallback />}>
            <KeepAliveRecoveryContext.Provider value={shown === "not-found"}>
              <KeepAlivePanes
                currentView={shown}
                notes={<ViewBoundary><NotesView /></ViewBoundary>}
                focus={<ViewBoundary><FocusWorkspace key={`${userId}:${focusHydrateEpoch}`} userId={userId} /></ViewBoundary>}
              />
            </KeepAliveRecoveryContext.Provider>
            <ViewBoundary key={shown}>{routeContent}</ViewBoundary>
          </Suspense>
        </AppShell>
      </TooltipProvider>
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
  // Tasks can stop loading on an empty saved copy, so their first server read re-runs it too.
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
