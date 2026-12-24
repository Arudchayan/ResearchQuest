import { useEffect, useState } from "react";
import {
  DEFAULT_FEED_FILTERS,
  loadFeedFilters,
  saveFeedFilters,
  type FeedFilters,
} from "../lib/feedFilters";

/** Wait for a pause in typing before querying. */
const SEARCH_DELAY_MS = 250;

function initialState(owner: string | undefined, generation = 0) {
  const filters = loadFeedFilters(owner);
  return { owner, generation, revision: 0, filters, term: filters.q };
}

/** The inbox filters, remembered per account on this device. */
export function useFeedFilters(userId: string | undefined) {
  const [stored, setState] = useState(() => initialState(userId));
  // Adjust during render, before any descendant can query with the new owner.
  // This also retires A's state on sign-out, even if A signs back in immediately.
  const state = stored.owner === userId ? stored : initialState(userId, stored.generation + 1);
  if (state !== stored) setState(state);
  const { filters, term, generation, revision } = state;

  useEffect(() => {
    if (term === filters.q) return;
    const query = filters.q;
    const timer = setTimeout(() => {
      setState(current =>
        current.generation === generation && current.revision === revision && current.filters.q === query
          ? { ...current, term: query }
          : current,
      );
    }, query ? SEARCH_DELAY_MS : 0);
    return () => clearTimeout(timer);
  }, [generation, revision, filters.q, term]);

  const replace = (next: FeedFilters, immediate = false) => {
    saveFeedFilters(userId, next);
    setState(current => current.generation === generation
      ? { ...current, filters: next, term: immediate ? next.q : current.term,
          revision: immediate || next.q !== current.filters.q ? current.revision + 1 : current.revision }
      : current);
  };

  return {
    filters,
    /** What the list is queried with; lags `filters` while the search is being typed. */
    applied: { ...filters, q: term },
    pending: term !== filters.q,
    change: (patch: Partial<FeedFilters>) => replace({ ...filters, ...patch }),
    reset: () => replace({ ...DEFAULT_FEED_FILTERS }, true),
  };
}
