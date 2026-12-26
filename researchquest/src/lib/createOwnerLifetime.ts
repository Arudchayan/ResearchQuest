import { useCallback, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { useShellStore } from "../store/shellStore";
import { useAppStore } from "../store/appStore";

/**
 * The caller's authenticated owner is explicit. Observe the store's owner as
 * well, using the next snapshot (not the facade's fan-out previous snapshot).
 * Once the owner leaves, returning to the same id cannot revive an operation.
 */
export function captureCreateOwnerLifetime(ownerId: string | undefined, observedAtRender: string | undefined, onRetired?: () => void) {
  const observedOwner = useAppStore.getState().user?.id;
  let active = Boolean(ownerId && observedAtRender === observedOwner && (!observedOwner || observedOwner === ownerId));
  const unsubscribe = useAppStore.subscribe((next) => {
    if (active && next.user?.id !== observedOwner) {
      active = false;
      unsubscribe();
      onRetired?.();
    }
  });
  return {
    isCurrent: () => active && useAppStore.getState().user?.id === observedOwner,
    dispose: () => {
      active = false;
      unsubscribe();
    },
  };
}

// Observe the actual owner domain directly, including A→B→A transitions
// which React can batch into one render with the same final owner id.
let owner = useShellStore.getState().user?.id;
let epoch = {};
const epochListeners = new Set<() => void>();
useShellStore.subscribe((next) => {
  if (next.user?.id === owner) return;
  owner = next.user?.id;
  epoch = {};
  epochListeners.forEach((listener) => listener());
});

function getEpoch() { return epoch; }
function subscribeEpoch(listener: () => void) {
  epochListeners.add(listener);
  return () => { epochListeners.delete(listener); };
}

/** A retained callback belongs to the render's owner lifetime, not whichever
 * config happens to be current when a later caller invokes it. */
export function useCreateOwnerEpoch(ownerId: string | undefined) {
  const observedEpoch = useSyncExternalStore(subscribeEpoch, getEpoch);
  const latest = useRef({ ownerId, observedEpoch });
  if (latest.current.ownerId !== ownerId || latest.current.observedEpoch !== observedEpoch) {
    latest.current = { ownerId, observedEpoch };
  }
  const captured = latest.current;
  const mounted = useRef(true);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  return useCallback(
    () => mounted.current && latest.current === captured && getEpoch() === observedEpoch,
    [captured, observedEpoch],
  );
}
