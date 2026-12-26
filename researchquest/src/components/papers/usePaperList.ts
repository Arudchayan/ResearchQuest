import { useCallback, useEffect, useMemo, useState } from "react";

import type { ActiveFilter } from "../ui/Toolbar";
import { useFilteredList } from "../../hooks/useFilteredList";
import { usePaperTopicLinks } from "../../hooks/usePaperTopicLinks";
import { compareNewestLibraryRows } from "../../lib/libraryContinuation";
import { useTopicsStore } from "../../store/topicsStore";
import type { Paper, ReadingStatus } from "../../types/database";
import { displayAuthor } from "../../utils/authorName";
import { compareText } from "../../utils/sort";
import { readingStatusText } from "../../utils/readingStatus";
import {
  EMPTY_YEAR_FILTER,
  isYearFilterActive,
  matchesYearFilter,
  paperPublicationYear,
  yearFilterError,
  type PaperYearFilter,
} from "../../utils/paperYearFilter";

export const PAPER_SORTS = [
  { value: "updated_desc", label: "Last updated" },
  { value: "updated_asc", label: "Longest untouched" },
  { value: "created_desc", label: "Last added" },
  { value: "created_asc", label: "First added" },
  { value: "title_asc", label: "Title, A to Z" },
  { value: "title_desc", label: "Title, Z to A" },
  { value: "year_desc", label: "Newest published" },
  { value: "year_asc", label: "Oldest published" },
] as const;
type PaperSort = (typeof PAPER_SORTS)[number]["value"];

export interface PaperFilters {
  status: ReadingStatus | "all";
  /** "all", "unassigned", or a topic id. */
  topic: string;
  year: PaperYearFilter;
}

const NO_FILTERS: PaperFilters = { status: "all", topic: "all", year: EMPTY_YEAR_FILTER };

const byId = (a: Paper, b: Paper) => compareText(a.id, b.id);
const byTitle = (a: Paper, b: Paper) => compareText(a.title || "", b.title || "") || byId(a, b);

/** Undated papers go last in both directions. */
function byYear(direction: 1 | -1) {
  return (a: Paper, b: Paper) => {
    const yearA = paperPublicationYear(a);
    const yearB = paperPublicationYear(b);
    if (yearA === yearB) return byTitle(a, b);
    if (yearA === null) return 1;
    if (yearB === null) return -1;
    return (yearA - yearB) * direction;
  };
}

const COMPARE: Record<PaperSort, (a: Paper, b: Paper) => number> = {
  updated_desc: compareNewestLibraryRows,
  updated_asc: (a, b) => compareNewestLibraryRows(b, a),
  created_desc: (a, b) => compareText(b.created_at, a.created_at) || byId(a, b),
  created_asc: (a, b) => compareText(a.created_at, b.created_at) || byId(a, b),
  title_asc: byTitle,
  title_desc: (a, b) => byTitle(b, a),
  year_desc: byYear(-1),
  year_asc: byYear(1),
};

const searchText = (paper: Paper) =>
  [paper.title || "", ...(paper.authors || []).map(displayAuthor), paper.doi || "", paper.abstract || ""].join(" ");

function yearLabel({ from, to, undated }: PaperYearFilter): string {
  if (undated === "only") return "Undated";
  const range = from.trim() && to.trim() ? `${from.trim()} to ${to.trim()}` : from.trim() ? `Since ${from.trim()}` : `Until ${to.trim()}`;
  return undated === "include" ? `${range}, or undated` : range;
}

/** The paper list's search, filters and order, and the papers they leave. */
export function usePaperList(papers: Paper[], userId: string | undefined) {
  const [searchInput, setSearchInput] = useState("");
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState(NO_FILTERS);
  const [sort, setSort] = useState<PaperSort>("updated_desc");
  const { status, topic, year } = filters;

  // Filtering waits for a pause in typing.
  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(searchInput), 150);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const topics = useTopicsStore((state) => state.topics);
  const topicVersion = topics.map((item) => `${item.id}:${item.paper_count}`).join(",");
  const links = usePaperTopicLinks(userId, topic !== "all", topicVersion);

  const matches = useCallback(
    (paper: Paper) => {
      if (!matchesYearFilter(paper, year)) return false;
      if (status !== "all" && paper.status !== status) return false;
      if (topic === "all") return true;
      const memberOf = links?.get(paper.id);
      return topic === "unassigned" ? Boolean(links) && !memberOf?.size : Boolean(memberOf?.has(topic));
    },
    [year, status, topic, links],
  );
  const compare = COMPARE[sort];
  const shown = useFilteredList(papers, query, searchText, compare, matches);

  const active = useMemo(() => {
    const tokens: ActiveFilter[] = [];
    const add = (id: keyof PaperFilters, label: string) =>
      tokens.push({ id, label, onRemove: () => setFilters((current) => ({ ...current, [id]: NO_FILTERS[id] })) });
    if (status !== "all") add("status", readingStatusText(status));
    if (topic !== "all") add("topic", topic === "unassigned" ? "No topic" : (topics.find((item) => item.id === topic)?.name ?? "Topic"));
    if (isYearFilterActive(year) && !yearFilterError(year)) add("year", yearLabel(year));
    return tokens;
  }, [status, topic, year, topics]);

  const undatedFrom = sort.startsWith("year_") ? shown.findIndex((paper) => paperPublicationYear(paper) === null) : -1;

  return {
    searchInput,
    setSearchInput,
    query,
    filters,
    setFilters,
    clearFilters: () => setFilters(NO_FILTERS),
    active,
    sort,
    setSort: (value: string) => setSort(value as PaperSort),
    compare,
    topics,
    shown,
    /** Everything narrowing the list, in words. */
    narrowedBy: [query.trim() && `“${query.trim()}”`, ...active.map((filter) => filter.label)].filter((part): part is string => Boolean(part)),
    /** Where the papers without a year begin, when the list is ordered by year. */
    undated: undatedFrom < 0 ? null : { from: undatedFrom, count: shown.length - undatedFrom },
  };
}

export type PaperList = ReturnType<typeof usePaperList>;
