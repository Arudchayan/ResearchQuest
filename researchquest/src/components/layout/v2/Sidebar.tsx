import { useDialogFocusReturn } from "../../../hooks/useDialogFocusReturn";
import { roundLevelProgress } from "../../../utils/levelProgress";
import { Suspense, useId, useState, useEffect, useLayoutEffect, type MouseEvent } from "react";
import {
  Search,
  LogOut,
  PanelRight,
  Activity,
  Sun,
  Moon,
  Flame,
  Database,
  Keyboard,
  KeyRound,
  Maximize2,
} from "lucide-react";
import { useAppStore } from "../../../store/appStore";
import { cn } from "../../../lib/utils";
import { isDemoMode } from "../../../lib/supabase";
import { SignOut } from "../../auth/SignOut";
import { navigateToView, pathForView } from "../../../lib/softNavigation";
import { libraryItems, planItems } from "./navigation";
import { XPExplainer } from "../XPExplainer";
import { lazyWithReload } from "../../../lib/lazyWithReload";
import { DeferredDataManagementDialog as DataManagementDialog } from "../../settings/DeferredDataManagementDialog";
import { useShallow } from "zustand/react/shallow";
import { Tooltip, TooltipTrigger, TooltipContent } from "../../ui/tooltip";

// Keep profile details out of the initial Today JS when the dialog is closed.
const ProfileDialog = lazyWithReload(() =>
  import("../ProfileDialog").then(({ ProfileDialog }) => ({ default: ProfileDialog })),
);

// Do not ship the disabled Settings panel in a default-off build.
const ApiAccessDialog = import.meta.env.VITE_ENABLE_API_KEY_SETTINGS === "true"
  ? lazyWithReload(() =>
    import("../../settings/ApiKeysPanel").then(({ ApiAccessDialog }) => ({ default: ApiAccessDialog })),
  )
  : null;

function OpeningAccountDialog({ label, onCancel }: { label: string; onCancel: (event: KeyboardEvent) => void }) {
  // Radix cannot handle Escape before its dialog code has loaded.
  useLayoutEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      event.stopPropagation();
      onCancel(event);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onCancel]);
  return <span role="status" className="sr-only">{label}</span>;
}

const navGroups = [
  { label: "Plan", items: planItems },
  { label: "Library", items: libraryItems },
];

export function Sidebar({ mobile = false, recoveringRoute = false }: { mobile?: boolean; recoveringRoute?: boolean }) {
  const streakId = useId();
  const {
    currentView,
    user,
    effectiveTheme,
    setTheme,
    isRightSidebarOpen,
    setIsRightSidebarOpen,
    setZenMode,
    setIsMobileSidebarOpen,
  } = useAppStore(
    useShallow((state) => ({
      currentView: state.currentView,
      user: state.user,
      effectiveTheme: state.effectiveTheme,
      setTheme: state.setTheme,
      isRightSidebarOpen: state.isRightSidebarOpen,
      setIsRightSidebarOpen: state.setIsRightSidebarOpen,
      setZenMode: state.setZenMode,
      setIsMobileSidebarOpen: state.setIsMobileSidebarOpen,
    })),
  );
  const modalFocus = useDialogFocusReturn();
  const [showXpGuide, setShowXpGuide] = useState(false);
  const [showProfile, setShowProfile] = useState<boolean | null>(null);
  const [showDataDialog, setShowDataDialog] = useState(false);
  const [apiAccessOwner, setApiAccessOwner] = useState<string | null>(null);

  useEffect(() => {
    const handleOpenDataManagement = (event: Event) => {
      modalFocus.remember(event instanceof CustomEvent && event.detail instanceof HTMLElement ? event.detail : document.activeElement);
      setShowDataDialog(true);
    };
    document.addEventListener("open-data-management", handleOpenDataManagement);
    return () =>
      document.removeEventListener(
        "open-data-management",
        handleOpenDataManagement,
      );
  }, [modalFocus.remember]);

  const [signingOut, setSigningOut] = useState(false);

  const toggleTheme = () => {
    const newTheme = effectiveTheme === "light" ? "dark" : "light";
    setTheme(newTheme);
  };

  const handleOpenSearch = (event: MouseEvent<HTMLButtonElement>) => {
    document.dispatchEvent(new CustomEvent("open-command-palette", { detail: event.currentTarget }));
  };

  const handleOpenShortcuts = (event: MouseEvent<HTMLButtonElement>) => {
    document.dispatchEvent(new CustomEvent("open-shortcuts-help", { detail: event.currentTarget }));
  };

  const xpProgress = user ? ((user.total_xp % 500) / 500) * 100 : 0;
  const currentLevel = user?.current_level || 1;
  const xpInLevel = user ? user.total_xp % 500 : 0;

  return (
    <aside
      aria-label="Sidebar"
      className={cn(
        "w-64 bg-bg-surface border-r border-border-subtle flex flex-col transition-colors duration-300 relative z-10",
        mobile ? "min-h-0 flex-1 overflow-y-auto overscroll-contain" : "h-full lg:overflow-y-auto",
      )}
    >
      <div className="p-6 pb-4">
        <div className="flex items-center gap-3 text-text-primary mb-6">
          <div className="w-8 h-8 bg-text-primary rounded-sm flex items-center justify-center text-bg-base font-serif font-bold text-lg">
            RQ
          </div>
          <span className="font-serif font-bold text-xl tracking-tight text-text-primary">
            ResearchQuest
          </span>
        </div>
        {isDemoMode && (
          <p className="mb-4 text-caption text-text-tertiary">
            Demo workspace — sample data on this device, not a live account.
          </p>
        )}

        <button
          onClick={handleOpenSearch}
          className="flex min-h-11 w-full items-center justify-between rounded-sm border border-border-moderate bg-bg-base px-3 py-2 text-small text-text-secondary shadow-sm transition-colors hover:border-border-strong hover:text-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
          aria-keyshortcuts="Control+K Meta+K"
        >
          <div className="flex items-center gap-2">
            <Search aria-hidden="true" className="w-4 h-4" />
            {/* Name from content ("Search or type a command") so it includes the visible text. */}
            <span>Search<span aria-hidden="true">...</span><span className="sr-only"> or type a command</span></span>
          </div>
          <kbd aria-hidden="true" className="hidden sm:inline-block px-1.5 py-0.5 text-caption font-medium text-text-tertiary bg-bg-elevated rounded-sm border border-border-subtle">
            <span className="mr-0.5">{typeof navigator !== "undefined" && navigator.platform.includes("Mac") ? "⌘" : "Ctrl+"}</span>K
          </kbd>
        </button>
      </div>

      <nav
        aria-label="Primary"
        className={cn(
          "space-y-6 px-4",
          mobile ? "flex-none py-1" : "sidebar-scroll min-h-0 flex-1 overflow-y-auto lg:min-h-16",
        )}
      >
        {navGroups.map((group) => (
          <div key={group.label}>
            <h2 className="mb-1 px-3 font-mono text-caption uppercase tracking-wider text-text-tertiary">
              {group.label}
            </h2>
            <div className="space-y-1">
              {group.items.map((item) => (
          <a
            key={item.id}
            href={pathForView(item.id)}
            onClick={(e) => {
              // Allow default behavior (new tab) if modifier keys are pressed
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
                return;
              }
              e.preventDefault();
              setIsMobileSidebarOpen(false);
              navigateToView(item.id, pathForView(item.id));
            }}
            className={cn(
              "flex min-h-11 w-full items-center gap-3 rounded-sm px-3 py-2.5 text-small font-medium transition-colors focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2",
              !recoveringRoute && currentView === item.id
                ? "bg-primary-50 text-text-primary font-semibold"
                : "text-text-secondary hover:bg-bg-elevated hover:text-text-primary",
            )}
            aria-current={!recoveringRoute && currentView === item.id ? "page" : undefined}
          >
            <item.icon className="w-5 h-5" aria-hidden="true" />
            {item.label}
          </a>
              ))}
            </div>
          </div>
        ))}
      </nav>

      {user && (
        <div className="px-4 py-4 space-y-4 lg:shrink-0">
          {/* XP Card */}
          <div className="p-3 bg-bg-base rounded-sm border border-border-subtle shadow-sm">
            <div className="flex items-center justify-between mb-2">
              <span className="text-caption font-serif font-bold text-text-primary tracking-wide uppercase">
                Level {currentLevel}
              </span>
              <button
                onClick={(event) => { modalFocus.remember(event.currentTarget); setShowXpGuide(true); }}
                className="text-text-tertiary hover:text-primary-500 rounded-sm focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
                aria-label="Learn about XP and Levels"
              >
                <Activity className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
            <div
              className="h-1.5 w-full bg-border-subtle rounded-sm overflow-hidden mb-1"
              role="progressbar"
              aria-label={`Level ${currentLevel} progress`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={roundLevelProgress(xpProgress)}
            >
              <div
                className="h-full bg-primary-500 transition-all duration-1000 ease-out"
                style={{ width: `${xpProgress}%` }}
              />
            </div>
            <div className="flex justify-between text-caption text-text-tertiary">
              <span>{xpInLevel} XP{isDemoMode ? " · demo only" : ""}</span>
              <span>500 XP</span>
            </div>
          </div>
        </div>
      )}

      <div className="p-4 border-t border-border-subtle space-y-1 lg:shrink-0">
        <div className="flex items-center justify-between px-3 py-2">
          <button
            onClick={(event) => { modalFocus.remember(event.currentTarget); setShowProfile(true); }}
            className="flex items-center gap-2 hover:bg-bg-elevated rounded-sm p-1 -ml-1 transition-colors text-left focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
            aria-describedby={streakId}
          >
            <div aria-hidden="true" className="w-8 h-8 rounded-full bg-bg-base border border-border-moderate text-text-primary flex items-center justify-center font-serif font-bold">
              {user?.username?.charAt(0).toUpperCase() || "U"}
            </div>
            <div className="text-caption">
              <span className="block font-medium text-text-primary truncate max-w-[80px]">
                User<span className="sr-only"> profile</span>
              </span>
              <span aria-hidden="true" className="flex items-center gap-1 text-text-secondary">
                <Flame className="w-3 h-3 text-warning" aria-hidden="true" />{" "}
                {user?.current_streak || 0}
              </span>
            </div>
          </button>
          <span id={streakId} className="sr-only">
            {user?.current_streak || 0}-day streak
          </span>
          <div className="flex items-center gap-1">
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  onClick={handleOpenShortcuts}
                  className="inline-flex min-h-11 min-w-11 items-center justify-center p-1.5 text-text-secondary hover:bg-bg-elevated hover:text-text-primary rounded-sm transition-colors focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
                  aria-label="Keyboard Shortcuts"
                >
                  <Keyboard className="w-4 h-4" aria-hidden="true" />
                </button>
              </TooltipTrigger>
              <TooltipContent>
                <p>Keyboard Shortcuts</p>
              </TooltipContent>
            </Tooltip>

            {!recoveringRoute && <>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  onClick={() => setIsRightSidebarOpen(!isRightSidebarOpen)}
                  className="inline-flex min-h-11 min-w-11 items-center justify-center p-1.5 text-text-secondary hover:bg-bg-elevated hover:text-text-primary rounded-sm transition-colors focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
                  aria-label={
                    isRightSidebarOpen
                      ? "Close context panel"
                      : "Open context panel"
                  }
                >
                  <PanelRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </TooltipTrigger>
              <TooltipContent>
                <p>Toggle Context Panel (Ctrl/Cmd+.)</p>
              </TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  onClick={() => setZenMode(true)}
                  className="inline-flex min-h-11 min-w-11 items-center justify-center p-1.5 text-text-secondary hover:bg-bg-elevated hover:text-text-primary rounded-sm transition-colors focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
                  aria-label="Enter Zen Mode"
                >
                  <Maximize2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </TooltipTrigger>
              <TooltipContent>
                <p>Enter Zen Mode ({typeof navigator !== "undefined" && navigator.platform.includes("Mac") ? "⌘+Shift+F" : "Ctrl+Shift+F"})</p>
              </TooltipContent>
            </Tooltip>

            </>}

            <button
              onClick={toggleTheme}
              className="inline-flex min-h-11 min-w-11 items-center justify-center p-1.5 text-text-secondary hover:bg-bg-elevated hover:text-text-primary rounded-sm transition-colors focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
              aria-label={
                effectiveTheme === "light"
                  ? "Switch to dark mode"
                  : "Switch to light mode"
              }
            >
              {effectiveTheme === "light" ? (
                <Moon className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Sun className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        <button
          onClick={(event) => { modalFocus.remember(event.currentTarget); setShowDataDialog(true); }}
          className="w-full flex items-center gap-3 px-3 py-2.5 rounded-sm text-small font-medium text-text-secondary hover:bg-bg-elevated hover:text-text-primary transition-colors focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
        >
          <Database className="w-4 h-4" aria-hidden="true" />
          Data & Backup
        </button>

        {ApiAccessDialog && !isDemoMode && user && (
          <button
            onClick={(event) => { modalFocus.remember(event.currentTarget); setApiAccessOwner(user.id); }}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-sm text-small font-medium text-text-secondary hover:bg-bg-elevated hover:text-text-primary transition-colors focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
          >
            <KeyRound className="w-4 h-4" aria-hidden="true" />
            API access
          </button>
        )}

        <button
          onClick={(event) => { modalFocus.remember(event.currentTarget); setSigningOut(true); }}
          className="w-full flex items-center gap-3 px-3 py-2.5 rounded-sm text-small font-medium text-warning hover:bg-warning-bg hover:text-warning transition-colors focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
        >
          <LogOut className="w-4 h-4" aria-hidden="true" />
          Sign Out
        </button>
      </div>

      {signingOut && user && (
        <SignOut userId={user.id} onStay={() => setSigningOut(false)} onCloseAutoFocus={modalFocus.restore} />
      )}

      <XPExplainer
        open={showXpGuide}
        onClose={() => setShowXpGuide(false)}
        onCloseAutoFocus={modalFocus.restore}
        currentLevel={currentLevel}
        totalXP={user?.total_xp || 0}
      />

      {showProfile !== null && (
        <Suspense fallback={<OpeningAccountDialog label="Opening profile…" onCancel={(event) => {
          setShowProfile(null);
          modalFocus.restore(event);
        }} />}>
          <ProfileDialog open={showProfile} onClose={() => setShowProfile(false)} onCloseAutoFocus={modalFocus.restore} />
        </Suspense>
      )}

      {ApiAccessDialog && !isDemoMode && user && apiAccessOwner === user.id && (
        <Suspense fallback={<OpeningAccountDialog label="Opening API access…" onCancel={(event) => {
          setApiAccessOwner(null);
          modalFocus.restore(event);
        }} />}>
          <ApiAccessDialog owner={user.id} onClose={() => setApiAccessOwner(null)} onCloseAutoFocus={modalFocus.restore} />
        </Suspense>
      )}

      <DataManagementDialog
        open={showDataDialog}
        onClose={() => setShowDataDialog(false)}
        onCloseAutoFocus={modalFocus.restore}
      />
    </aside>
  );
}
