const chunkImporters = [
  () => import("../components/dashboard/Dashboard"),
  () => import("../components/layout/CommandPalette"),
];

let prefetchPendingOrDone = false;

/**
 * Warm Dashboard and Command Palette after first paint.
 * Skipped entirely on data-saver connections; Notes/Focus chunks stay
 * on-demand so idle prefetch never competes with visible work. Runs only
 * while the page is visible, via idle time (fallback: short timeout).
 */
export function prefetchPlanChunks(): void {
  const connection =
    typeof navigator !== "undefined"
      ? (navigator as Navigator & { connection?: { saveData?: boolean } })
          .connection
      : undefined;
  if (connection?.saveData || prefetchPendingOrDone) {
    return;
  }
  prefetchPendingOrDone = true;
  const run = () => {
    if (typeof document !== "undefined" && document.hidden) {
      prefetchPendingOrDone = false;
      return;
    }
    // Wait for both attempts so a retry never overlaps work still in flight.
    // Navigation retains its own lazyWithReload recovery for stale chunks.
    void Promise.allSettled(chunkImporters.map((load) => load())).then((results) => {
      if (results.some((result) => result.status === "rejected")) {
        prefetchPendingOrDone = false;
      }
    });
  };
  if (typeof requestIdleCallback === "function") {
    requestIdleCallback(run, { timeout: 4000 });
    return;
  }
  window.setTimeout(run, 1);
}
