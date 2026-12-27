import { useEffect, useRef, type ReactNode } from "react";
import { useShallow } from "zustand/react/shallow";

import { installHistoryScroll } from "../../../lib/historyScroll";
import { isDemoMode } from "../../../lib/supabase";
import { cn } from "../../../lib/utils";
import { useAppStore } from "../../../store/appStore";
import { DemoBar, DemoStorageNotice } from "../../demo/DemoWorkspaceNotices";
import { Button } from "../../ui/button";
import { RightSidebar } from "../RightSidebar";
import { MobileHeader } from "./MobileHeader";
import { MobileTabBar } from "./MobileTabBar";
import { shortcut } from "./platform";
import { ShellDialogs } from "./ShellDialogs";
import { Sidebar } from "./Sidebar";

interface AppShellProps {
  children: ReactNode;
  /** Notices about the whole workspace. They take space above the view instead of covering it. */
  notice?: ReactNode;
  recoveringRoute?: boolean;
  /** The next view is on its way; what is on screen is the one being left. */
  busy?: boolean;
}

/**
 * The frame around every view. It is exactly as tall as the window on every
 * screen size, and <main> is the one element that scrolls (or a ScrollPane
 * inside it), so virtual lists always know how much of them is visible.
 */
export function AppShell({ children, notice, recoveringRoute = false, busy = false }: AppShellProps) {
  const mainRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (mainRef.current) return installHistoryScroll(mainRef.current);
  }, []);
  const { isRightSidebarOpen, isZenMode, toggleZenMode } = useAppStore(
    useShallow((state) => ({
      isRightSidebarOpen: state.isRightSidebarOpen,
      isZenMode: state.isZenMode,
      toggleZenMode: state.toggleZenMode,
    })),
  );

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (recoveringRoute || !(event.metaKey || event.ctrlKey)) return;
      if (event.shiftKey && event.key.toLowerCase() === "f") {
        event.preventDefault();
        toggleZenMode();
      }
      if (!event.shiftKey && event.key === ".") {
        event.preventDefault();
        const state = useAppStore.getState();
        state.setIsRightSidebarOpen(!state.isRightSidebarOpen);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [toggleZenMode, recoveringRoute]);

  const zen = isZenMode && !recoveringRoute;

  return (
    <div data-testid="app-shell" className="flex h-screen-dynamic w-full min-w-0 overflow-hidden bg-bg-base">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-skip-link focus:rounded-control focus:bg-bg-surface focus:px-4 focus:py-2 focus:font-semibold focus:text-primary-500 focus:shadow-md"
      >
        Skip to content
      </a>
      {!zen && <Sidebar recoveringRoute={recoveringRoute} />}
      <div data-testid="app-shell-content" className="flex min-w-0 flex-1 flex-col">
        {zen ? (
          <div className="flex shrink-0 justify-end border-b border-border-subtle bg-bg-base px-2">
            <Button type="button" variant="ghost" onClick={() => toggleZenMode()}>
              Exit zen mode
              <kbd aria-hidden="true" className="font-sans text-caption font-normal text-text-tertiary">{shortcut("F", { shift: true })}</kbd>
            </Button>
          </div>
        ) : (
          <MobileHeader recoveringRoute={recoveringRoute} />
        )}
        <DemoBar />
        {isDemoMode && <DemoStorageNotice />}
        {notice}
        <div className="flex min-h-0 flex-1">
          <main
            ref={mainRef}
            id="main-content"
            data-scroll-pane=""
            tabIndex={-1}
            aria-busy={busy || undefined}
            // Positioned, so hidden labels inside scroll with it rather than stretching the page.
            className="relative min-w-0 flex-1 overflow-y-auto overscroll-contain bg-bg-surface outline-none aria-busy:opacity-60 aria-busy:transition-opacity aria-busy:delay-300"
          >
            {children}
          </main>
          {!zen && !recoveringRoute && isRightSidebarOpen && (
            <aside
              data-testid="right-panel"
              aria-label="Context panel"
              className="w-80 shrink-0 overflow-y-auto border-l border-border-subtle bg-bg-surface max-xl:hidden"
            >
              <RightSidebar />
            </aside>
          )}
        </div>
        {/* Room for a message, which would otherwise lie on whatever is at the bottom of the view. */}
        <div aria-hidden="true" className={cn("shrink-0 bg-bg-base lg:hidden", zen ? "h-(--toast-reach)" : "h-(--toast-strip,0px)")} />
        {!zen && <MobileTabBar recoveringRoute={recoveringRoute} />}
      </div>
      <ShellDialogs />
      <div className="sr-only" role="status" aria-live="polite">
        {zen ? "Zen mode on" : "Zen mode off"}
      </div>
    </div>
  );
}
