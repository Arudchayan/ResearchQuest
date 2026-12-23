import { Archive, ArchiveRestore, CalendarClock, CheckCheck } from "lucide-react";
import type { Idea } from "../../types/database";
import { highlightMatch } from "../../utils/highlight";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { EmptyState } from "../ui/EmptyState";
import { buildReviewQueue, formatReviewDate } from "./ideaResearch";
import { IDEA_RATING_FIELDS, PRIORITY_RULE, rankIdeasByPriority } from "./ideaBoardData";
import { IDEA_STAGES } from "./ideaStages";
import type { IdeaBoardActions } from "./useIdeaBoardActions";

export type IdeaBoardView = "board" | "priority" | "review" | "archived";

interface ListProps {
  ideas: Idea[];
  searchQuery: string;
  setSelectedIdea: (idea: Idea) => void;
  actions: Pick<IdeaBoardActions, "unarchiveIdea" | "clearReviewDate">;
}

function IdeaRow({
  idea,
  searchQuery,
  setSelectedIdea,
  children,
}: {
  idea: Idea;
  searchQuery: string;
  setSelectedIdea: (idea: Idea) => void;
  children?: React.ReactNode;
}) {
  const stage = IDEA_STAGES.find(({ id }) => id === idea.stage) ?? IDEA_STAGES[0];
  return (
    <li>
      <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="min-w-0 flex-1">
          <h3 className="line-clamp-2 font-medium leading-snug text-text-primary">
            <button
              type="button"
              onClick={() => setSelectedIdea(idea)}
              className="rounded text-left underline-offset-4 hover:underline focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
              aria-label={`Open idea: ${idea.title || "Untitled"}`}
              data-idea-card={idea.id}
            >
              {idea.title ? highlightMatch(idea.title, searchQuery) : "Untitled"}
            </button>
          </h3>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <Badge variant={stage.badgeVariant}>{stage.label}</Badge>
            {children}
          </div>
        </div>
      </Card>
    </li>
  );
}

export function IdeaArchivedList({
  ideas,
  searchQuery,
  setSelectedIdea,
  actions,
}: ListProps) {
  return (
    <section aria-label="Archived ideas" className="mx-auto w-full max-w-3xl space-y-3">
      <p className="text-small text-text-secondary">
        Archived ideas keep their stage and links. Restoring one returns it to the board.
      </p>
      {ideas.length === 0 ? (
        <EmptyState
          icon={<Archive />}
          title={searchQuery ? "No archived matches" : "No archived ideas"}
          description={
            searchQuery
              ? "Try a different search."
              : "Archive an idea from its details to move it out of the way without losing it."
          }
          className="min-h-48 rounded-surface border-2 border-dashed border-border-subtle"
        />
      ) : (
        <ul className="space-y-3">
          {ideas.map((idea) => (
            <IdeaRow
              key={idea.id}
              idea={idea}
              searchQuery={searchQuery}
              setSelectedIdea={setSelectedIdea}
            >
              <span className="text-caption text-text-tertiary">
                {`Archived ${new Date(idea.archived_at as string).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" })}`}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void actions.unarchiveIdea(idea)}
                aria-label={`Restore ${idea.title || "untitled idea"} from archive`}
              >
                <ArchiveRestore aria-hidden="true" className="h-3 w-3" />
                Restore
              </Button>
            </IdeaRow>
          ))}
        </ul>
      )}
    </section>
  );
}

interface ReviewProps extends ListProps {
  /** Local calendar date (YYYY-MM-DD) that separates due from upcoming. */
  today: string;
}

export function IdeaReviewQueue({
  ideas,
  today,
  searchQuery,
  setSelectedIdea,
  actions,
}: ReviewProps) {
  const { due, upcoming } = buildReviewQueue(ideas, today);

  const renderGroup = (label: string, group: Idea[], tone: "due" | "upcoming") => (
    <section aria-label={label} className="space-y-3">
      <h2 className="flex items-center gap-2 text-subtitle font-semibold text-text-primary">
        {label}
        <Badge variant={tone === "due" ? "warning" : "neutral"} aria-label={`${group.length} ideas`}>
          {group.length}
        </Badge>
      </h2>
      {group.length === 0 ? (
        <p className="text-small text-text-tertiary">
          {tone === "due" ? "Nothing is due for review." : "Nothing is scheduled ahead."}
        </p>
      ) : (
        <ul className="space-y-3">
          {group.map((idea) => (
            <IdeaRow
              key={idea.id}
              idea={idea}
              searchQuery={searchQuery}
              setSelectedIdea={setSelectedIdea}
            >
              <span className="flex items-center gap-1 text-caption text-text-secondary">
                <CalendarClock aria-hidden="true" className="h-3 w-3" />
                {tone === "due" ? "Due " : "Review on "}
                {formatReviewDate(idea.next_review_date as string)}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void actions.clearReviewDate(idea)}
                aria-label={`Clear review date for ${idea.title || "untitled idea"}`}
              >
                <CheckCheck aria-hidden="true" className="h-3 w-3" />
                Clear date
              </Button>
            </IdeaRow>
          ))}
        </ul>
      )}
    </section>
  );

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6">
      {renderGroup("Due for review", due, "due")}
      {renderGroup("Upcoming reviews", upcoming, "upcoming")}
    </div>
  );
}

function RatingFactors({ idea }: { idea: Idea }) {
  return (
    <span className="flex flex-wrap gap-x-3 text-caption text-text-secondary">
      {IDEA_RATING_FIELDS.map(({ key, label }) => (
        <span key={key}>{`${label} ${idea[key] ?? "–"}`}</span>
      ))}
    </span>
  );
}

/** Ideas ranked by impact x confidence / effort, with unscored ideas apart. */
export function IdeaPriorityList({
  ideas,
  searchQuery,
  setSelectedIdea,
}: Omit<ListProps, "actions">) {
  const { scored, unscored } = rankIdeasByPriority(ideas);
  return (
    <div className="mx-auto w-full max-w-3xl space-y-6">
      <p className="text-small text-text-secondary">
        {PRIORITY_RULE}, each rated 1-5 on an idea. Higher scores come first.
      </p>
      <section aria-label="Ranked ideas" className="space-y-3">
        <h2 className="text-subtitle font-semibold text-text-primary">
          Ranked ({scored.length})
        </h2>
        {scored.length === 0 ? (
          <p className="text-small text-text-tertiary">
            No idea has all three ratings yet. Rate impact, effort and confidence in an idea's details.
          </p>
        ) : (
          <ol className="space-y-3">
            {scored.map(({ idea, score }, index) => (
              <IdeaRow key={idea.id} idea={idea} searchQuery={searchQuery} setSelectedIdea={setSelectedIdea}>
                <Badge variant="success">{`#${index + 1} · Score ${score.toFixed(2)}`}</Badge>
                <RatingFactors idea={idea} />
              </IdeaRow>
            ))}
          </ol>
        )}
      </section>
      <section aria-label="Unscored ideas" className="space-y-3">
        <h2 className="text-subtitle font-semibold text-text-primary">
          Unscored ({unscored.length})
        </h2>
        <ul className="space-y-3">
          {unscored.map((idea) => (
            <IdeaRow key={idea.id} idea={idea} searchQuery={searchQuery} setSelectedIdea={setSelectedIdea}>
              <Badge variant="neutral">Not scored</Badge>
              <RatingFactors idea={idea} />
            </IdeaRow>
          ))}
        </ul>
      </section>
    </div>
  );
}
