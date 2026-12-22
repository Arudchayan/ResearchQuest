import { useSyncExternalStore } from "react";
import {
  subscribeStaleKeys,
  getStaleKeysSnapshot,
} from "../../lib/idbCache";
import { useShellStore, type DataSyncResource } from "../../store/shellStore";

function subscribeOnline(listener: () => void) {
  window.addEventListener("online", listener);
  window.addEventListener("offline", listener);
  return () => {
    window.removeEventListener("online", listener);
    window.removeEventListener("offline", listener);
  };
}

/**
 * Shell-level banner shown ONLY while a list is rendering stale cached data
 * pending revalidation, saying whether that is being fixed. Mounted once in
 * `App.tsx`; hidden otherwise so the healthy path renders exactly as before.
 */
export function StaleBanner() {
  const staleKeys = useSyncExternalStore(
    subscribeStaleKeys,
    getStaleKeysSnapshot,
  );
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine);
  // `list:<resource>:<userId>`; feed lists have no status here.
  const resources = staleKeys.map((key) => key.split(":")[1] as DataSyncResource);
  const checking = useShellStore((state) =>
    resources.some((resource) => state.dataSyncStatus[resource]?.checking));
  const failed = useShellStore((state) =>
    resources.some((resource) => state.dataSyncErrors[resource]));

  if (staleKeys.length === 0) return null;

  const state = !online ? "You're offline. " : checking ? "Refreshing. " : failed ? "Refresh failed. " : "";

  return (
    <div
      role="status"
      aria-live="polite"
      className="border-b border-amber-500/30 bg-amber-500/10 px-4 py-1.5 text-center text-xs text-amber-700 dark:text-amber-300"
    >
      {`${state}Showing cached data that may be out of date.`}
    </div>
  );
}
