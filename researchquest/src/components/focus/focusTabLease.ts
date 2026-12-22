// Single-owner lease for a live Focus run across same-profile tabs.
//
// The timer lives in one shared localStorage record, so two tabs would
// otherwise both count down, both complete, and both claim the reward. The tab
// that is actually running the clock holds a heartbeat lease; every other tab
// follows read-only (it mirrors the shared run but cannot start, pause, retarget
// or complete it) until the user explicitly takes over, or the owner's lease
// goes away (tab closed/reloaded, or no heartbeat within the TTL).
import { useCallback, useEffect, useState } from "react";
import {
  FOCUS_LEASE_STORAGE_KEY,
  FOCUS_LEASE_TTL_MS,
  FOCUS_TIMER_STORAGE_KEY,
  readFocusLease as readLease,
  type FocusLease,
} from "./focusUtils";

export { FOCUS_LEASE_STORAGE_KEY, FOCUS_LEASE_TTL_MS };

/** Heartbeat cadence while running. Hidden tabs may throttle it to ~1/min. */
export const FOCUS_LEASE_HEARTBEAT_MS = 2_000;

const fallbackTabId = () =>
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** Identifies this document; a reload is a new tab id. */
export const FOCUS_TAB_ID: string =
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : fallbackTabId();

// Set once this document starts to unload. focusSessionGuard remounts Focus
// during `pagehide`, and the remounted clock would otherwise claim the lease
// again. The reloaded page would then see that claim as another live tab.
let documentLeaving = false;
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => {
    documentLeaving = true;
    releaseFocusLease();
  });
  // Restored from the back/forward cache.
  window.addEventListener("pageshow", () => {
    documentLeaving = false;
  });
}

/** True when a different, still-live tab owns the running clock. */
export function isFocusLeaseHeldByOtherTab(
  now = Date.now(),
  tabId = FOCUS_TAB_ID,
): boolean {
  if (typeof window === "undefined") return false;
  const lease = readLease();
  return !!lease && lease.tabId !== tabId && now - lease.at < FOCUS_LEASE_TTL_MS;
}

/** Claim or refresh the lease for this tab (also used by explicit take-over). */
export function claimFocusLease(runId: string | null, now = Date.now(), tabId = FOCUS_TAB_ID): void {
  if (documentLeaving && tabId === FOCUS_TAB_ID) return;
  try {
    window.localStorage.setItem(
      FOCUS_LEASE_STORAGE_KEY,
      JSON.stringify({ tabId, runId, at: now } satisfies FocusLease),
    );
  } catch {
    // Storage unavailable: the tab behaves as a single-tab app.
  }
}

/** Drop the lease, but only if this tab still owns it. */
export function releaseFocusLease(tabId = FOCUS_TAB_ID): void {
  try {
    if (readLease()?.tabId === tabId) {
      window.localStorage.removeItem(FOCUS_LEASE_STORAGE_KEY);
    }
  } catch {
    // Ignore.
  }
}

/**
 * Runs the lease for this tab. While `running` it heartbeats the lease unless
 * another live tab holds it, in which case this tab follows read-only.
 * `rehydrate` re-reads the shared timer record when another tab changes it.
 */
export function useFocusTabLease(
  running: boolean,
  runId: string | null,
  rehydrate: () => unknown,
) {
  const [following, setFollowing] = useState(() => running && isFocusLeaseHeldByOtherTab());

  useEffect(() => {
    if (!running) {
      setFollowing(false);
      releaseFocusLease();
      return;
    }
    const refresh = () => {
      if (isFocusLeaseHeldByOtherTab()) {
        setFollowing(true);
        return;
      }
      setFollowing(false);
      claimFocusLease(runId);
    };
    refresh();
    const heartbeat = window.setInterval(refresh, FOCUS_LEASE_HEARTBEAT_MS);
    const onStorage = (event: StorageEvent) => {
      if (event.key === FOCUS_LEASE_STORAGE_KEY) refresh();
    };
    window.addEventListener("storage", onStorage);
    return () => {
      window.clearInterval(heartbeat);
      window.removeEventListener("storage", onStorage);
      // Unmounting stops this tab's clock authority; another tab may take it.
      releaseFocusLease();
    };
  }, [running, runId]);

  // Mirror another tab's changes to the shared run (pause, resume, complete,
  // reset) so a follower never shows or acts on stale state.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === FOCUS_TIMER_STORAGE_KEY) void rehydrate();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [rehydrate]);

  const takeOver = useCallback(() => {
    claimFocusLease(runId);
    setFollowing(false);
  }, [runId]);

  return { following, takeOver };
}
