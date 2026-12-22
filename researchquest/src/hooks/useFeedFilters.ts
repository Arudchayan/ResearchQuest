import { useEffect, useState } from "react";
import {
  DEFAULT_FEED_FILTERS,
  loadFeedFilters,
  saveFeedFilters,
  type FeedFilters,
} from "../lib/feedFilters";

/** Wait for a pause in typing before querying. */
const SEARCH_DELAY_MS = 250;

/** The inbox filters, remembered per account on this device. */
export function useFeedFilters(userId: string | undefined) {
  const [state, setState] = useState(() => ({ owner: userId, filters: loadFeedFilters(userId) }));
  const filters = state.owner === userId ? state.filters : loadFeedFilters(userId);
  const [term, setTerm] = useState(filters.q);

  useEffect(() => {
    const timer = setTimeout(() => setTerm(filters.q), filters.q ? SEARCH_DELAY_MS : 0);
    return () => clearTimeout(timer);
  }, [filters.q]);

  const replace = (next: FeedFilters) => {
    saveFeedFilters(userId, next);
    setState({ owner: userId, filters: next });
  };

  return {
    filters,
    /** What the list is queried with; lags `filters` while the search is being typed. */
    applied: { ...filters, q: term },
    pending: term !== filters.q,
    change: (patch: Partial<FeedFilters>) => replace({ ...filters, ...patch }),
    reset: () => replace(DEFAULT_FEED_FILTERS),
  };
}
