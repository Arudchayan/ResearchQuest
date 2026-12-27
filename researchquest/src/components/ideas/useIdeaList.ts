import { useCallback, useEffect, useMemo, useState } from "react";

import { useFilteredList } from "../../hooks/useFilteredList";
import { useTopicsStore } from "../../store/topicsStore";
import type { Idea } from "../../types/database";
import type { ActiveFilter } from "../ui/Toolbar";
import { EVIDENCE_FILTERS, ideaHeadings, ideaOrder, matchesIdeaFilters, NO_IDEA_FILTERS, type IdeaFilters, type IdeaSort } from "./ideaFilters";
import { ideaPlace, keepIdeaPlace } from "./ideaPlace";
import { useIdeaTopicFilter } from "./useIdeaTopicFilter";

const searchText = (idea: Idea) => `${idea.title || ""} ${idea.description || ""}`;

/** The search, filters, order and layout of the ideas, and the ideas they leave. */
export function useIdeaList(ideas: Idea[], userId: string | undefined, open: Idea | null) {
  const [first] = useState(() => ideaPlace(userId));
  const [searchInput, setSearchInput] = useState(first.query);
  const [query, setQuery] = useState(first.query);
  const [filters, setFilters] = useState(first.filters);
  const [sort, setSort] = useState(first.sort);
  const [layout, setLayout] = useState(first.layout);

  // Filtering waits for a pause in typing.
  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(searchInput), 150);
    return () => window.clearTimeout(timer);
  }, [searchInput]);
  useEffect(() => keepIdeaPlace(userId, { query: searchInput, filters, sort, layout }), [userId, searchInput, filters, sort, layout]);

  const topics = useTopicsStore((state) => state.topics);
  // Read again when an idea closes: its topics may have changed while it was open.
  const inTopic = useIdeaTopicFilter(userId, filters.topic === "all" ? "" : filters.topic, open?.id);
  const matches = useCallback(
    (idea: Idea) => matchesIdeaFilters(idea, filters) && (!inTopic || inTopic.has(idea.id)),
    [filters, inTopic],
  );
  const compare = useMemo(() => ideaOrder(sort), [sort]);
  const shown = useFilteredList(ideas, query, searchText, compare, matches);
  const headings = useMemo(() => ideaHeadings(shown, sort), [shown, sort]);

  const active = useMemo(() => {
    const { stage, topic, evidence, review, archived } = filters;
    const tokens: ActiveFilter[] = [];
    const add = (id: keyof IdeaFilters, label: string) =>
      tokens.push({ id, label, onRemove: () => setFilters((current) => ({ ...current, [id]: NO_IDEA_FILTERS[id] })) });
    if (archived === "archived") add("archived", "Archived");
    if (stage !== "all") add("stage", stage);
    if (topic !== "all") add("topic", topics.find((item) => item.id === topic)?.name ?? "Topic");
    if (evidence !== "all") add("evidence", EVIDENCE_FILTERS[evidence]);
    if (review !== "all") add("review", review === "due" ? "Review due" : "Review planned");
    return tokens;
  }, [filters, topics]);

  return {
    searchInput,
    setSearchInput,
    query,
    filters,
    setFilters,
    active,
    clearFilters: () => setFilters(NO_IDEA_FILTERS),
    sort,
    setSort: (value: string) => setSort(value as IdeaSort),
    layout,
    setLayout,
    topics,
    shown,
    headings,
    compare,
    narrowed: active.length > 0 || query.trim() !== "",
  };
}
export type IdeaList = ReturnType<typeof useIdeaList>;
