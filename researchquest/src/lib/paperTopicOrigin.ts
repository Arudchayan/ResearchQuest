import { pathForView } from "./softNavigation";

const topicOriginParam = "fromTopic";

export function paperPathFromTopic(paperId: string, topicId: string): string {
  return `${pathForView("papers", paperId)}?${new URLSearchParams({
    [topicOriginParam]: topicId,
  })}`;
}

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
