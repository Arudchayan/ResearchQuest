import { createContext, useContext, useLayoutEffect, useRef } from "react";

// Only the retained Notes/Focus panes receive this value. Their portals live
// outside the hidden/inert wrapper, so they must close explicitly on recovery.
export const KeepAliveRecoveryContext = createContext(false);

export function useDismissDuringRouteRecovery(open: boolean, dismiss: () => void): boolean {
  const recovering = useContext(KeepAliveRecoveryContext);
  const dismissed = useRef(false);
  useLayoutEffect(() => {
    if (!recovering || !open) { dismissed.current = false; return; }
    if (dismissed.current) return;
    dismissed.current = true;
    dismiss(); // Cancel the pending UI, never confirm its action.
  }, [recovering, open, dismiss]);
  return recovering;
}
