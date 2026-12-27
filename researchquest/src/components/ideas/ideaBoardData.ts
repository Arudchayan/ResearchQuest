import { ideaPriorityScore } from "./ideaPriority";
import { compareNewestLibraryRows } from "../../lib/libraryContinuation";
import type { Idea, IdeaStage } from "../../types/database";

export type IdeaSortOption =
  | "updated_desc"
  | "updated_asc"
  | "created_desc"
  | "created_asc"
  | "title_asc"
  | "title_desc";

export function buildSearchIndex(ideas: Idea[]) {
  return (ideas || []).map((idea) => ({
    idea,
    searchText: [idea.title || "", idea.description || ""]
      .join(" ")
      .toLowerCase(),
  }));
}

function compareText(a: string, b: string) {
  return a > b ? 1 : a < b ? -1 : 0;
}

function compareIdeas(a: Idea, b: Idea, sort: IdeaSortOption) {
  switch (sort) {
    case "updated_desc":
      return compareNewestLibraryRows(a, b);
    case "updated_asc":
      return compareText(a.updated_at, b.updated_at);
    case "created_desc":
      return compareText(b.created_at, a.created_at);
    case "created_asc":
      return compareText(a.created_at, b.created_at);
    case "title_asc":
      return compareText(a.title || "", b.title || "");
    case "title_desc":
      return compareText(b.title || "", a.title || "");
    default:
      return 0;
  }
}

/** Scored ideas best first (ties: newest edit), and the unscored remainder. */
export function rankIdeasByPriority(ideas: Idea[]) {
  const scored: { idea: Idea; score: number }[] = [];
  const unscored: Idea[] = [];
  for (const idea of ideas) {
    const score = ideaPriorityScore(idea);
    if (score === null) unscored.push(idea);
    else scored.push({ idea, score });
  }
  scored.sort((a, b) => b.score - a.score || compareNewestLibraryRows(a.idea, b.idea));
  return { scored, unscored };
}

/** Pinned ideas in shortlist order. */
export function pinnedIdeas(ideas: Idea[]) {
  return ideas
    .filter((idea) => typeof idea.pin_order === "number")
    .sort((a, b) => (a.pin_order as number) - (b.pin_order as number));
}

export function filterAndSortIdeas(
  ideas: Idea[],
  index: ReturnType<typeof buildSearchIndex>,
  query: string,
  sort: IdeaSortOption,
  /** When set, only ideas assigned to the chosen topic remain. */
  topicIdeaIds: ReadonlySet<string> | null = null,
) {
  // The unfiltered default intentionally keeps the store's order and array identity.
  if (!query && !topicIdeaIds && sort === "updated_desc") return ideas || [];

  const normalizedQuery = query.toLowerCase();
  const result: Idea[] = query ? [] : [...(ideas || [])];
  if (query) {
    for (const { idea, searchText } of index) {
      if (searchText.includes(normalizedQuery)) result.push(idea);
    }
  }
  const scoped = topicIdeaIds ? result.filter((idea) => topicIdeaIds.has(idea.id)) : result;
  return scoped.sort((a, b) => compareIdeas(a, b, sort));
}

export function groupIdeasByStage(ideas: Idea[]) {
  const buckets: Record<IdeaStage, Idea[]> = {
    Seed: [],
    Developing: [],
    Supported: [],
    Mature: [],
  };
  for (const idea of ideas) buckets[idea.stage].push(idea);
  return buckets;
}
