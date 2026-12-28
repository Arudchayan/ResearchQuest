import { evidenceBySide } from "../../lib/ideaEvidence";
import { compareNewestLibraryRows } from "../../lib/libraryContinuation";
import type { Idea, IdeaStage } from "../../types/database";
import { compareText } from "../../utils/sort";
import { pinOf } from "./ideaPins";
import { compareByPriority, ideaPriorityScore } from "./ideaPriority";
import { isIdeaArchived, isReviewDue } from "./ideaResearch";
import { IDEA_STAGES } from "./ideaStages";

export const IDEA_SORTS = [
  { value: "updated_desc", label: "Last updated" },
  { value: "updated_asc", label: "Longest untouched" },
  { value: "created_desc", label: "Last added" },
  { value: "created_asc", label: "First added" },
  { value: "title_asc", label: "Title, A to Z" },
  { value: "title_desc", label: "Title, Z to A" },
  { value: "stage", label: "Stage" },
  { value: "priority", label: "Priority" },
  { value: "review", label: "Next review" },
] as const;
export type IdeaSort = (typeof IDEA_SORTS)[number]["value"];

/** What the evidence of an idea lacks. */
export const EVIDENCE_FILTERS = {
  none: "No evidence yet",
  one_sided: "Nothing against it",
  unjudged: "Sources not yet judged",
} as const;

export interface IdeaFilters {
  stage: IdeaStage | "all";
  /** "all", or a topic id. */
  topic: string;
  evidence: keyof typeof EVIDENCE_FILTERS | "all";
  review: "due" | "scheduled" | "all";
  archived: "active" | "archived";
}
export const NO_IDEA_FILTERS: IdeaFilters = { stage: "all", topic: "all", evidence: "all", review: "all", archived: "active" };

/** Everything but the topic, which is read from the server. */
export function matchesIdeaFilters(idea: Idea, { stage, evidence, review, archived }: IdeaFilters): boolean {
  if (isIdeaArchived(idea) !== (archived === "archived")) return false;
  if (stage !== "all" && idea.stage !== stage) return false;
  if (review === "due" && !isReviewDue(idea)) return false;
  if (review === "scheduled" && !idea.next_review_date) return false;
  if (evidence === "all") return true;
  const { supports, challenges, unjudged } = evidenceBySide(idea);
  if (evidence === "unjudged") return unjudged.length > 0;
  if (evidence === "one_sided") return supports.length > 0 && challenges.length === 0;
  return supports.length + challenges.length + unjudged.length === 0;
}

const byId = (a: Idea, b: Idea) => compareText(a.id, b.id);
const byTitle = (a: Idea, b: Idea) => compareText(a.title || "", b.title || "") || byId(a, b);
const stageOf = (idea: Idea) => IDEA_STAGES.indexOf(idea.stage);

const COMPARE: Record<IdeaSort, (a: Idea, b: Idea) => number> = {
  updated_desc: compareNewestLibraryRows,
  updated_asc: (a, b) => compareNewestLibraryRows(b, a),
  created_desc: (a, b) => compareText(b.created_at, a.created_at) || byId(a, b),
  created_asc: (a, b) => compareText(a.created_at, b.created_at) || byId(a, b),
  title_asc: byTitle,
  title_desc: (a, b) => byTitle(b, a),
  stage: (a, b) => stageOf(a) - stageOf(b) || compareNewestLibraryRows(a, b),
  priority: compareByPriority,
  // The earliest date first, and those without one last.
  review: (a, b) => compareText(a.next_review_date || "9999", b.next_review_date || "9999") || compareNewestLibraryRows(a, b),
};

/** Pinned ideas come first in every order. */
export const ideaOrder = (sort: IdeaSort) => (a: Idea, b: Idea) =>
  (pinOf(a) ?? Infinity) - (pinOf(b) ?? Infinity) || COMPARE[sort](a, b);

/** The heading an idea stands under. Null in an order that has no groups. */
function groupOf(idea: Idea, sort: IdeaSort): string | null {
  if (pinOf(idea) !== null) return "Pinned";
  if (sort === "stage") return idea.stage;
  if (sort === "priority") return ideaPriorityScore(idea) === null ? "Not rated" : "Highest priority first";
  if (sort === "review") return isReviewDue(idea) ? "Review due" : idea.next_review_date ? "Review later" : "No review date";
  return null;
}

/** The headings of an ordered list, by the index they stand above. */
export function ideaHeadings(ideas: readonly Idea[], sort: IdeaSort): Map<number, string> {
  const starts: { index: number; group: string | null }[] = [];
  ideas.forEach((idea, index) => {
    const group = groupOf(idea, sort);
    if (index === 0 || starts[starts.length - 1]!.group !== group) starts.push({ index, group });
  });
  if (starts.length === 1 && starts[0]!.group === null) return new Map();
  return new Map(starts.map(({ index, group }, at) =>
    [index, `${group ?? "Other ideas"} (${(starts[at + 1]?.index ?? ideas.length) - index})`]));
}
