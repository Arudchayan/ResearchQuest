import { useSyncExternalStore } from "react";
import {
  subscribeStaleKeys,
  getStaleKeysSnapshot,
} from "../../lib/idbCache";
import { resourcePhase, useShellStore, type AppView, type DataSyncResource } from "../../store/shellStore";

/** The saved lists each screen reads; a stale one elsewhere is not its concern. */
const VIEW_LISTS: Record<AppView, readonly string[]> = {
  dashboard: ["notes", "papers", "ideas", "tasks", "topics"],
  insights: ["notes", "papers", "ideas", "tasks", "topics"],
  notes: ["notes"],
  papers: ["papers"],
  ideas: ["ideas"],
  tasks: ["tasks"],
  focus: ["notes", "papers", "tasks"],
  topics: ["topics"],
  feeds: ["feed_items"],
};

function subscribeOnline(listener: () => void) {
  window.addEventListener("online", listener);
  window.addEventListener("offline", listener);
  return () => {
    window.removeEventListener("online", listener);
    window.removeEventListener("offline", listener);
  };
}

/**
 * Shell-level banner shown ONLY while the current screen is rendering stale
 * cached data pending revalidation, naming it and saying whether that is being
 * fixed. Mounted once in `App.tsx`; hidden otherwise.
 */
export function StaleBanner({ currentView }: { currentView: AppView }) {
  const staleKeys = useSyncExternalStore(
    subscribeStaleKeys,
    getStaleKeysSnapshot,
  );
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine);
  // `list:<resource>:<userId>`; feed lists have no status here.
  const resources = [...new Set(staleKeys.map((key) => key.split(":")[1]!))]
    .filter((resource) => VIEW_LISTS[currentView].includes(resource));
  // A string, so the selector stays stable between unrelated updates.
  const phases = useShellStore((state) => resources.map((name) => {
    const resource = name as DataSyncResource;
    return resourcePhase(state.dataSyncStatus[resource], state.dataSyncErrors[resource], true);
  }).join());

  if (resources.length === 0) return null;

  const state = !online ? "You're offline. "
    : /loading|refreshing/.test(phases) ? "Refreshing. "
    : phases.includes("failed") ? "Refresh failed. " : "";
  const names = resources.map((resource) => resource.replace("_", " ")).join(", ");

  return (
    <div
      role="status"
      aria-live="polite"
      className="border-b border-amber-500/30 bg-amber-500/10 px-4 py-1.5 text-center text-xs text-amber-700 dark:text-amber-300"
    >
      {`${state}Showing cached data that may be out of date: ${names}.`}
    </div>
  );
}
