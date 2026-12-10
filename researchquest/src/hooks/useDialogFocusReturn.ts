import { useCallback, useRef } from "react";

/** Capture the actual opener before a modal moves focus, including pointer opens. */
export function useDialogFocusReturn() {
  const opener = useRef<HTMLElement | null>(null);
  const remember = useCallback((element: Element | null = document.activeElement) => {
    opener.current = element instanceof HTMLElement && element !== document.body ? element : null;
  }, []);
  const restore = useCallback((event: Event) => {
    event.preventDefault();
    const target = opener.current;
    opener.current = null;
    if (target?.isConnected && !target.closest("[inert]")) {
      target.focus({ preventScroll: true });
      if (document.activeElement === target) return;
    }
    document.getElementById("main-content")?.focus({ preventScroll: true });
  }, []);
  return { remember, restore };
}
