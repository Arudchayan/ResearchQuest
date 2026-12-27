import type { FeedItem, FeedSource } from "../../types/database";
import { FEED_SOURCE_ALL, FEED_SOURCE_UNATTRIBUTED, feedItemMatchesFilters, isInvalidDateRange, type FeedFilters } from "../../lib/feedFilters";
import { feedSourceAttribution } from "../../utils/feedSources";

/** Export only explicit, currently matching loaded IDs, never the whole inbox. */
export function buildFeedShortlist({
  owner, selectedIds, items, filters, sources, sourcesLoaded, includeAnnotations,
}: {
  owner: string | undefined;
  selectedIds: ReadonlySet<string>;
  items: readonly FeedItem[];
  filters: FeedFilters;
  sources: readonly FeedSource[];
  sourcesLoaded: boolean;
  includeAnnotations: boolean;
}) {
  if (!owner || !selectedIds.size || isInvalidDateRange(filters)) return null;
  const ownSources = sources.filter(source => source.user_id === owner);
  const matching = items.filter(item => selectedIds.has(item.id) &&
    item.user_id === owner && feedItemMatchesFilters(item, filters));
  if (matching.length !== selectedIds.size || new Set(matching.map(item => item.id)).size !== selectedIds.size) return null;

  const source = filters.source === FEED_SOURCE_ALL
    ? { state: "all", label: "All sources" }
    : feedSourceAttribution(filters.source === FEED_SOURCE_UNATTRIBUTED ? null : filters.source, ownSources, sourcesLoaded);
  return {
    version: 1,
    kind: "researchquest-feed-shortlist",
    scope: {
      view: filters.view, type: filters.type, status: filters.status, source,
      from: filters.from || null, to: filters.to || null,
      searchApplied: Boolean(filters.q.trim()), searchTextIncluded: false,
      privateAnnotationsIncluded: includeAnnotations,
    },
    leads: matching.map(item => ({
      id: item.id,
      title: item.title,
      type: item.type,
      status: item.status,
      source: feedSourceAttribution(item.source_id, ownSources, sourcesLoaded),
      ...(includeAnnotations ? { triageNote: item.triage_note ?? null, dismissReason: item.dismiss_reason ?? null } : {}),
    })),
  };
}
