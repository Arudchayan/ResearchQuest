import type { ReactNode } from "react";

import { evidenceBySide, evidenceTally } from "../../lib/ideaEvidence";
import type { Idea } from "../../types/database";
import { highlightMatch } from "../../utils/highlight";
import { firstWords } from "../../utils/noteLinks";
import { Row, type RowProps } from "../ui/RowList";
import { StageLabel, StatusLabel } from "../ui/StatusLabel";
import type { IdeaSort } from "./ideaFilters";
import { pinOf } from "./ideaPins";
import { ideaPriorityScore } from "./ideaPriority";
import { formatReviewDate, isReviewDue } from "./ideaResearch";

/** "3 for, 1 against", or what there is instead. */
function tally(idea: Idea): string {
  const unjudged = evidenceBySide(idea).unjudged.length;
  return evidenceTally(idea) || (unjudged ? `${unjudged} not yet judged` : "No evidence");
}

/** What the order is about, or what waits for the user, before the first words of the description. */
function facts(idea: Idea, sort: IdeaSort): ReactNode[] {
  const { next_review_date: review, archived_at: archived } = idea;
  const score = sort === "priority" ? ideaPriorityScore(idea) : null;
  return [
    archived && `Archived ${formatReviewDate(archived.slice(0, 10))}`,
    isReviewDue(idea) ? <StatusLabel tone="warning">Review due</StatusLabel> : review && !archived && sort === "review" && `Review ${formatReviewDate(review)}`,
    score !== null && `Priority ${score.toFixed(1)}`,
  ].filter(Boolean);
}

export interface IdeaRowProps extends Pick<RowProps, "selected" | "menu"> {
  idea: Idea;
  query: string;
  sort: IdeaSort;
  /** On the board the column says the stage, and the row can be dragged as a link can. */
  onBoard?: boolean;
  href?: string | undefined;
  /** Undefined outside selection mode. */
  picked: boolean | undefined;
  onOpen: (idea: Idea) => void;
  onPick: (idea: Idea) => void;
}

export function IdeaRow({ idea, query, sort, onBoard = false, href, picked, onOpen, onPick, ...row }: IdeaRowProps) {
  const title = idea.title || "Untitled";
  const first = facts(idea, sort);
  const words = firstWords(idea.description ?? "");
  return (
    <Row
      label={title}
      verb="Open idea"
      margin={onBoard ? `${pinOf(idea) === null ? "" : "Pinned, "}${tally(idea)}` : <StageLabel stage={idea.stage} />}
      title={highlightMatch(title, query)}
      secondary={(first.length > 0 || words) && (
        <>
          {first.map((fact, index) => <span key={index}>{fact}{(index < first.length - 1 || words) && " · "}</span>)}
          {highlightMatch(words, query)}
        </>
      )}
      trailing={onBoard ? undefined : tally(idea)}
      {...row}
      {...(picked === undefined
        ? { href, onOpen: () => onOpen(idea) }
        : { checked: picked, checkVerb: "Select idea", onCheckedChange: () => onPick(idea) })}
    />
  );
}
