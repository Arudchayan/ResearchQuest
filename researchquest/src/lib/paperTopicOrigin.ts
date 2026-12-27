import { pathForView } from "./softNavigation";
import { parseRoute } from "./router";
import type { ConnectedKind } from "./topicConnectedWork";
import { onAccountChange } from "./accountState";

const topicOriginParam = "fromTopic";

export function pathFromTopic(view: ConnectedKind, itemId: string, topicId: string): string {
  return `${pathForView(view, itemId)}?${new URLSearchParams({
    [topicOriginParam]: topicId,
  })}`;
}

export function paperPathFromTopic(paperId: string, topicId: string): string {
  return pathFromTopic("papers", paperId, topicId);
}

/** The record the URL says was opened from a topic, if any. */
export function getTopicOrigin(
  location: Pick<Location, "pathname" | "search"> = window.location,
): { view: ConnectedKind; itemId: string; topicId: string } | null {
  const topicId = new URLSearchParams(location.search).get(topicOriginParam);
  const { view, itemId } = parseRoute(location.pathname);
  if (!topicId || !itemId || (view !== "notes" && view !== "papers" && view !== "ideas")) return null;
  return { view, itemId, topicId };
}

/** Where the user was on a topic page before opening one of its records. */
export interface TopicPlace {
  top: number;
  /** Loaded row count of each expanded category. */
  expanded: Partial<Record<ConnectedKind, number>>;
}

export const topicPlaces = new Map<string, TopicPlace>();
onAccountChange(() => topicPlaces.clear());

export function getPaperTopicOrigin(
  paperId: string,
  location: Pick<Location, "pathname" | "search"> = window.location,
): string | null {
  if (location.pathname !== pathForView("papers", paperId)) return null;
  return new URLSearchParams(location.search).get(topicOriginParam) || null;
}

/** A paper opened from the general list is not opened from a topic. */
export function clearPaperTopicOrigin(): void {
  const url = new URL(window.location.href);
  if (!url.searchParams.has(topicOriginParam)) return;
  url.searchParams.delete(topicOriginParam);
  window.history.replaceState(window.history.state, "", url);
}
