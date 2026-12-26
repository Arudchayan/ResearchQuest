import { useEffect, useRef, type FocusEvent } from "react";
import { Toaster } from "sonner";

const list = (within: Element) => within.querySelector("[data-sonner-toaster]");

/**
 * Messages at the bottom of the window. One stays for as long as the pointer
 * or the keyboard focus is on it, so Undo is never a race, and Alt+T jumps to
 * the newest one's action from anywhere. Escape goes back to where you were.
 */
export function AppToaster({ theme }: { theme: "light" | "dark" }) {
  const region = useRef<HTMLDivElement>(null);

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
        richColors
        duration={4000}
        // --toast-bottom (index.css) keeps toasts above the mobile tab bar.
        offset={{ bottom: "var(--toast-bottom)" }}
        mobileOffset={{ bottom: "var(--toast-bottom)" }}
        theme={theme}
        closeButton
      />
    </div>
  );
}

export default AppToaster;
