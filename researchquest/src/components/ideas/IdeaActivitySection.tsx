import type { Idea } from "../../types/database";
import { readStageHistory } from "./ideaResearch";

/** Stage decisions recorded for an idea, newest first. */
export function IdeaActivitySection({ idea }: { idea: Idea }) {
  const events = readStageHistory(idea).slice().reverse();
  return (
    <section aria-labelledby={`idea-activity-${idea.id}`}>
      <h2
        id={`idea-activity-${idea.id}`}
        className="mb-3 text-lg font-semibold text-text-primary"
      >
        Idea activity
      </h2>
      {events.length === 0 ? (
        <p className="text-small italic text-text-tertiary">
          No stage changes recorded yet.
        </p>
      ) : (
        <ol aria-label="Stage changes" className="space-y-2">
          {events.map((event, index) => (
            <li
              key={`${event.at}-${index}`}
              className="rounded-control border border-border-subtle bg-bg-base p-3"
            >
              <p className="text-small font-medium text-text-primary">
                {`${event.from} → ${event.to}`}
              </p>
              <p className="text-caption text-text-tertiary">
                <time dateTime={event.at}>
                  {new Date(event.at).toLocaleString("en-US", {
                    year: "numeric",
                    month: "short",
                    day: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </time>
              </p>
              {event.reason && (
                <p className="mt-1 text-small text-text-secondary">
                  {`Reason: ${event.reason}`}
                </p>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
