import type { Idea } from "../../types/database";
import { Section } from "../ui/Section";
import { LongText } from "./LongText";
import { readStageHistory } from "./ideaResearch";

const day = (date: string) => new Date(date).toLocaleDateString(undefined, { dateStyle: "medium" });

/** The date beside what happened, or above it where both do not fit. */
const ENTRY = "gap-x-4 @2xs:grid @2xs:grid-cols-[6rem_minmax(0,1fr)]";

/** Each change of stage with the reason given for it, newest first, back to the beginning. */
export function IdeaHistory({ idea }: { idea: Idea }) {
  const events = readStageHistory(idea).reverse();
  return (
    <Section title="History">
      <div className="@container">
      <ol aria-label="History" className="flex flex-col gap-2 text-small">
        {events.map(({ from, to, at, reason }, index) => (
          <li key={`${at}-${index}`} className={ENTRY}>
            <time dateTime={at} title={new Date(at).toLocaleString()} className="@2xs:text-right text-text-secondary">{day(at)}</time>
            <div>
              <p>{from} to {to}</p>
              {reason && <LongText what="reason" className="whitespace-pre-wrap text-text-secondary">{reason}</LongText>}
            </div>
          </li>
        ))}
        <li className={ENTRY}>
          <time dateTime={idea.created_at} className="@2xs:text-right text-text-secondary">{day(idea.created_at)}</time>
          <p>Added</p>
        </li>
      </ol>
      </div>
    </Section>
  );
}
