import { parseRoute, type AppView } from "./router";

const VIEW_LABELS: Record<AppView, string> = {
  dashboard: "Dashboard",
  insights: "Insights",
  notes: "Notes",
  papers: "Papers",
  ideas: "Ideas",
  tasks: "Tasks",
  focus: "Focus Studio",
  topics: "Topics",
  feeds: "Feeds",
};

/**
 * The in-app destination a signed-out visitor was trying to reach, for the
 * account-recovery continuation note. Only recognised workspace routes count;
 * the dashboard is the default landing and unsupported paths are ignored.
 * The address itself is never rewritten or sent anywhere.
 */
export function recoveryReturnLabel(pathname: string): string | null {
  const route = parseRoute(pathname);
  if (!route.isValid || !route.view || route.view === "dashboard") return null;
  return VIEW_LABELS[route.view];
}
