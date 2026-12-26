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
