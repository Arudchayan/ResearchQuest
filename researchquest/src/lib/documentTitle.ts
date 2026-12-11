import { useEffect } from "react";
import type { AppView } from "./router";

/** Matches the static `<title>` in index.html, used before a workspace view is shown. */
export const DEFAULT_DOCUMENT_TITLE = "ResearchQuest — Research workspace";
const APP_NAME = "ResearchQuest";

/** Same labels as the workspace navigation, so the tab names the destination the user picked. */
const VIEW_TITLES: Record<AppView, string> = {
  dashboard: "Today",
  insights: "Insights",
  tasks: "Tasks",
  focus: "Focus Studio",
  notes: "Notes",
  papers: "Papers",
  ideas: "Ideas",
  topics: "Topics",
  feeds: "Feeds",
};

/**
 * Document title for a workspace destination. Only the view is named: record
 * titles are user content, and a missing or private record must not leak into
 * the tab, history menu, or screen-reader announcements.
 */
export function documentTitleFor(view: AppView | null, routeError: string | null): string {
  if (routeError || !view) return `Page not found | ${APP_NAME}`;
  return `${VIEW_TITLES[view]} | ${APP_NAME}`;
}

/** Keep `document.title` in step with the current workspace destination. */
export function useDocumentTitle(view: AppView | null, routeError: string | null, enabled = true): void {
  useEffect(() => {
    document.title = enabled ? documentTitleFor(view, routeError) : DEFAULT_DOCUMENT_TITLE;
  }, [view, routeError, enabled]);
}
