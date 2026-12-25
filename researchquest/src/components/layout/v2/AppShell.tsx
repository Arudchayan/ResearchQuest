import { Menu, X, ChevronsDown, Search } from "lucide-react";
import type { ReactNode } from "react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Sidebar } from "./Sidebar";
import { MobileTabBar } from "./MobileTabBar";
import { RightSidebar } from "../RightSidebar";
import { useAppStore } from "../../../store/appStore";
import { cn } from "../../../lib/utils";
import { installHistoryScroll } from "../../../lib/historyScroll";
import { useShallow } from "zustand/react/shallow";
import { Tooltip, TooltipTrigger, TooltipContent } from "../../ui/tooltip";
import { OnboardingGuide } from "../OnboardingGuide";
import { DemoStorageNotice } from "../../demo/DemoWorkspaceNotices";
import { isDemoFirstRunPath } from "../../../lib/demoData";

const FocusTimerIndicator = lazy(() => import("../../focus/FocusTimerIndicator"));

interface AppShellProps {
  children: ReactNode;
  recoveringRoute?: boolean;
}

export function AppShell({ children, recoveringRoute = false }: AppShellProps) {
  const mainRef = useRef<HTMLElement>(null);
  const currentView = useAppStore(state => state.currentView);
  const [focusVisited, setFocusVisited] = useState(false);
  useEffect(() => { if (currentView === "focus") setFocusVisited(true); }, [currentView]);
  useEffect(() => {
    if (mainRef.current) return installHistoryScroll(mainRef.current);
  }, []);
  const mobileSidebarTriggerRef = useRef<HTMLButtonElement>(null);
  const mobileDrawerRef = useRef<HTMLDivElement>(null);
  const mobileSidebarWasOpenRef = useRef(false);
  // OPTIMIZATION: Use shallow selector to prevent unnecessary re-renders when other parts of the store change
  const {
    isMobileSidebarOpen,
    setIsMobileSidebarOpen,
    isRightSidebarOpen,
    isZenMode,
    toggleZenMode,
    effectiveTheme,
  } = useAppStore(
    useShallow((state) => ({
      isMobileSidebarOpen: state.isMobileSidebarOpen,
      setIsMobileSidebarOpen: state.setIsMobileSidebarOpen,
      isRightSidebarOpen: state.isRightSidebarOpen,
      isZenMode: state.isZenMode,
      toggleZenMode: state.toggleZenMode,
      effectiveTheme: state.effectiveTheme,
    })),
  );
  const isDemoFirstRunSurface =
    typeof window !== "undefined" &&
    isDemoFirstRunPath(window.location.pathname);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (recoveringRoute) return;
      // Toggle Zen Mode: Ctrl+Shift+F (or Cmd+Shift+F)
      if (
        (e.metaKey || e.ctrlKey) &&
        e.shiftKey &&
        (e.key === "F" || e.key === "f")
      ) {
        e.preventDefault();
        toggleZenMode();
      }

      // Toggle Context Panel (Right Sidebar): Ctrl+. (or Cmd+.)
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key === ".") {
        e.preventDefault();
        useAppStore.getState().setIsRightSidebarOpen(!useAppStore.getState().isRightSidebarOpen);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [toggleZenMode, recoveringRoute]);

  useEffect(() => {
    if (!isMobileSidebarOpen) {
      if (mobileSidebarWasOpenRef.current) {
        mobileSidebarTriggerRef.current?.focus();
      }
      mobileSidebarWasOpenRef.current = false;
      return;
    }

    mobileSidebarWasOpenRef.current = true;

    const drawer = mobileDrawerRef.current;
    const closeButton = drawer?.querySelector<HTMLButtonElement>(
      '[aria-label="Close sidebar"]',
    );
    closeButton?.focus();

    const handleDrawerKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setIsMobileSidebarOpen(false);
        return;
      }

      if (event.key !== "Tab" || !drawer) {
        return;
      }

      const focusable = drawer.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (!first || !last) {
        event.preventDefault();
        return;
      }

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleDrawerKeyDown);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", handleDrawerKeyDown);
      document.body.style.overflow = "unset";
    };
  }, [isMobileSidebarOpen, setIsMobileSidebarOpen]);

  // The drawer is `lg:hidden`; crossing the desktop breakpoint must also release
  // its scroll lock and the inert page behind it.
  useEffect(() => {
    if (!isMobileSidebarOpen) return;
    const desktop = window.matchMedia("(min-width: 1024px)");
    const closeOnDesktop = () => {
      if (desktop.matches) setIsMobileSidebarOpen(false);
    };
    closeOnDesktop();
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, [isMobileSidebarOpen, setIsMobileSidebarOpen]);

  const showChrome = !isDemoFirstRunSurface && (recoveringRoute || !isZenMode);

  // Bound desktop chrome to the viewport; long pages scroll inside main.
  return (
    <div
      data-testid="app-shell"
      {...(isDemoFirstRunSurface ? { "data-first-run": "true" } : {})}
      className={`relative flex min-h-[100dvh] w-full min-w-0 overflow-x-hidden bg-bg-base font-sans text-text-primary selection:bg-primary-500 selection:text-bg-base ${effectiveTheme} ${showChrome ? "lg:h-dvh lg:overflow-hidden" : ""}`}
    >
      {/* Skip to content link for accessibility */}
      {showChrome ? (
      <a
        href="#main-content"
        tabIndex={0}
        className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 focus:z-skip-link focus:px-4 focus:py-2 focus:bg-bg-surface focus:text-primary-500 focus:font-medium focus:outline-hidden focus:ring-2 focus:ring-focus focus:ring-offset-2 focus:ring-offset-bg-base focus:rounded-sm focus:shadow-md"
      >
        Skip to content
      </a>
      ) : null}

      {/* Desktop Sidebar */}
      {showChrome && (
        <div
          className="hidden h-full min-h-0 shrink-0 bg-bg-surface text-text-primary lg:block"
          {...(isMobileSidebarOpen ? { inert: true } : {})}
        >
          <Sidebar recoveringRoute={recoveringRoute} />
        </div>
      )}

      {/* Mobile Sidebar Overlay */}
      {isMobileSidebarOpen && showChrome && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-40 bg-overlay lg:hidden"
          onClick={() => setIsMobileSidebarOpen(false)}
        />
      )}

      {/* Mobile Sidebar */}
      {isMobileSidebarOpen && showChrome && (
        <div
          ref={mobileDrawerRef}
          role="dialog"
          aria-label="Main navigation"
          aria-modal="true"
          className={cn(
            "fixed inset-y-0 left-0 z-50 flex w-64 max-w-[calc(100vw-1rem)] flex-col border-r border-border-subtle bg-bg-surface text-text-primary shadow-lg lg:hidden",
          )}
        >
          <button
            onClick={() => setIsMobileSidebarOpen(false)}
            className="mr-4 mt-1 inline-flex shrink-0 self-end min-h-11 min-w-11 items-center justify-center rounded-sm bg-bg-surface text-text-tertiary hover:text-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
            aria-label="Close sidebar"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
          <Sidebar mobile recoveringRoute={recoveringRoute} />
        </div>
      )}

      {/* Main Content */}
      <div
        data-testid="app-shell-content"
        className="flex min-w-0 flex-1 flex-col overflow-hidden"
        {...(isMobileSidebarOpen ? { inert: true } : {})}
      >
        {/* Mobile Header */}
        {showChrome && (
          <header className="flex h-16 shrink-0 items-center justify-between border-b border-border-subtle bg-bg-surface px-4 lg:hidden">
            <div className="flex items-center">
              <button
                ref={mobileSidebarTriggerRef}
                onClick={() => setIsMobileSidebarOpen(true)}
                className="-ml-2 inline-flex min-h-11 min-w-11 items-center justify-center rounded-sm text-text-secondary hover:bg-bg-elevated hover:text-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
                aria-label="Open sidebar"
              >
                <Menu className="w-5 h-5" aria-hidden="true" />
              </button>
              <span className="ml-3 font-serif font-bold text-lg">ResearchQuest</span>
            </div>
              <button
                onClick={(event) => document.dispatchEvent(new CustomEvent("open-command-palette", { detail: event.currentTarget }))}
                className="-mr-2 inline-flex min-h-11 min-w-11 items-center justify-center rounded-sm text-text-secondary hover:bg-bg-elevated hover:text-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
                aria-label="Open search"
            >
              <Search className="w-5 h-5" aria-hidden="true" />
            </button>
          </header>
        )}

        {showChrome && !recoveringRoute && focusVisited && currentView !== "focus" && (
          <Suspense fallback={null}><FocusTimerIndicator /></Suspense>
        )}
        <DemoStorageNotice />

        {/* Content Area */}
          <main
            ref={mainRef}
            id="main-content"
            className="min-w-0 flex-1 overflow-auto pb-20 lg:min-h-0 lg:pb-0"
            tabIndex={-1}
          >
          {children}
        </main>

        {!recoveringRoute && !isZenMode && !isDemoFirstRunSurface && (
          <div className="pointer-events-none fixed bottom-20 right-4 z-30 w-[min(calc(100%-2rem),24rem)] lg:bottom-6">
            <div className="pointer-events-auto">
              <OnboardingGuide variant="contextual" />
            </div>
          </div>
        )}

        {/* Mobile Bottom Tab Bar */}
        {showChrome && <MobileTabBar recoveringRoute={recoveringRoute} />}
      </div>

      {/* Right Sidebar (Context Panel) */}
      {showChrome && !recoveringRoute && isRightSidebarOpen && (
        <aside
          data-testid="right-panel"
          aria-label="Context panel"
          className="hidden h-full min-h-0 w-80 shrink-0 border-l border-border-subtle bg-bg-surface xl:flex"
          {...(isMobileSidebarOpen ? { inert: true } : {})}
        >
          <div className="h-full w-full min-w-0">
            <RightSidebar />
          </div>
        </aside>
      )}

      {/* Screen-reader announcement for Zen Mode changes */}
      <div className="sr-only" role="status" aria-live="polite">
        {isZenMode && !recoveringRoute ? "Zen Mode enabled" : "Zen Mode disabled"}
      </div>

      {/* Zen Mode Exit Button */}
      {isZenMode && !recoveringRoute && !isDemoFirstRunSurface && (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              onClick={() => toggleZenMode()}
              className="group fixed bottom-6 right-6 z-skip-link inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border border-border-moderate bg-bg-elevated/80 text-text-secondary shadow-lg backdrop-blur-xs transition-all hover:bg-bg-base hover:text-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
              aria-label="Exit Zen Mode"
            >
              <ChevronsDown className="w-5 h-5 group-hover:scale-110 transition-transform" aria-hidden="true" />
            </button>
          </TooltipTrigger>
          <TooltipContent>
            <p>
              Exit Zen Mode (
              {typeof navigator !== "undefined" &&
              navigator.platform.includes("Mac")
                ? "⌘+Shift+F"
                : "Ctrl+Shift+F"}
              )
            </p>
          </TooltipContent>
        </Tooltip>
      )}
    </div>
  );
}
