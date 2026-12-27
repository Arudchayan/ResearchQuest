import { useEffect, useRef, type FocusEvent } from "react";
import { Check, CircleAlert, TriangleAlert, X } from "lucide-react";
import { Toaster } from "sonner";

const list = (within: Element) => within.querySelector("[data-sonner-toaster]");

/**
 * On a phone the bottom of the window is where Save and Cancel are. The page
 * and any dialog make room for a message there instead of lying under it: the
 * heights below are what index.css calls --toast-strip and --toast-reach.
 */
function useRoomForMessages(region: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const toasts = region.current;
    if (!toasts) return;
    const root = document.documentElement.style;
    const measure = () => {
      const front = toasts.querySelector<HTMLElement>('[data-sonner-toast][data-front="true"]:not([data-removed="true"])');
      const strip = front ? front.offsetHeight + 16 : 0;
      if (strip) root.setProperty("--toast-strip", `${strip}px`);
      else root.removeProperty("--toast-strip");
    };
    const observer = new MutationObserver(measure);
    observer.observe(toasts, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-front", "data-removed", "data-mounted"] });
    return () => {
      observer.disconnect();
      root.removeProperty("--toast-strip");
    };
  }, [region]);
}

const button = "control-size inline-flex shrink-0 cursor-pointer items-center rounded-control px-2 font-semibold hover:bg-bg-elevated";

/**
 * Messages at the bottom of the window. One stays for as long as the pointer
 * or the keyboard focus is on it, so Undo is never a race, and Alt+T jumps to
 * the newest one's action from anywhere. Escape goes back to where you were.
 */
export function AppToaster() {
  const region = useRef<HTMLDivElement>(null);
  useRoomForMessages(region);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const toasts = region.current;
      if (!toasts) return;
      if (event.altKey && !event.ctrlKey && !event.metaKey && event.code === "KeyT") {
        const newest = toasts.querySelector<HTMLElement>('[data-sonner-toast][data-front="true"]');
        if (!newest) return;
        event.preventDefault();
        (newest.querySelector<HTMLElement>("[data-action]") ?? newest).focus({ preventScroll: true });
      } else if (event.key === "Escape" && document.activeElement && toasts.contains(document.activeElement)) {
        event.stopPropagation();
        // The library hands focus back to its previous owner on blur.
        (document.activeElement as HTMLElement).blur();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  // The library pauses its timers for the pointer only, so focus reports itself as one.
  const hold = (event: FocusEvent<HTMLDivElement>) => {
    list(event.currentTarget)?.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
  };
  const release = (event: FocusEvent<HTMLDivElement>) => {
    if (event.currentTarget.contains(event.relatedTarget)) return;
    list(event.currentTarget)?.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: document.body }));
  };

  return (
    <div ref={region} onFocus={hold} onBlur={release}>
      <Toaster
        // Not a real key: the listener above replaces the library's own, which types "†" into Mac text fields.
        hotkey={["KeyNone"]}
        customAriaLabel="Messages, Alt+T"
        // Bottom, so toasts never cover the close and back actions of a header.
        position="bottom-center"
        duration={4000}
        icons={{
          success: <Check aria-hidden="true" className="size-4 text-success" />,
          warning: <TriangleAlert aria-hidden="true" className="size-4 text-warning" />,
          error: <CircleAlert aria-hidden="true" className="size-4 text-destructive" />,
          close: <X aria-hidden="true" className="size-4" />,
        }}
        // Its own look off, ours on. It keeps the stacking, the swipe and the timers.
        toastOptions={{
          unstyled: true,
          closeButtonAriaLabel: "Close message",
          classNames: {
            toast: "flex w-(--width) items-center gap-2 rounded-surface border border-border-moderate bg-bg-surface py-1 pl-4 pr-1 font-sans text-small text-text-primary shadow-lg focus-visible:outline-2! focus-visible:outline-focus! data-[expanded=false]:data-[front=false]:*:opacity-0",
            icon: "shrink-0",
            content: "min-w-0 flex-1 py-1.5",
            description: "text-text-secondary",
            actionButton: `${button} text-primary-500`,
            cancelButton: `${button} text-text-secondary`,
            closeButton: "control-square order-last inline-flex shrink-0 cursor-pointer items-center justify-center rounded-control text-text-secondary hover:bg-bg-elevated hover:text-text-primary",
          },
        }}
        // --toast-bottom (index.css) keeps toasts above the mobile tab bar.
        offset={{ bottom: "var(--toast-bottom)" }}
        mobileOffset={{ bottom: "var(--toast-bottom)" }}
        // Colours come from our tokens, which follow the theme by themselves.
        theme="light"
        closeButton
      />
    </div>
  );
}

export default AppToaster;
