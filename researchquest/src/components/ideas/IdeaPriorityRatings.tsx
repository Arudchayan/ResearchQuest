import type { Idea } from "../../types/database";
import { IDEA_RATING_FIELDS, PRIORITY_RULE, ideaPriorityScore } from "./ideaBoardData";

interface Props {
  idea: Idea;
  onChange: (updates: Partial<Idea>) => void;
}

/** Optional 1-5 ratings that feed the Priority view; saved as they change. */
export function IdeaPriorityRatings({ idea, onChange }: Props) {
  const score = ideaPriorityScore(idea);
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium text-text-secondary">
        Priority ratings (optional)
      </legend>
      <div className="flex flex-wrap gap-3">
        {IDEA_RATING_FIELDS.map(({ key, label, hint }) => (
          <label key={key} className="flex flex-col gap-1 text-small text-text-secondary">
            {label}
            <select
              value={idea[key] ?? ""}
              onChange={(event) =>
                onChange({ [key]: event.target.value ? Number(event.target.value) : null })
              }
              aria-label={`${label} (${hint})`}
              className="min-h-11 rounded-control border border-border-subtle bg-bg-base px-2 py-1 text-small text-text-primary focus:outline-hidden focus:ring-2 focus:ring-focus md:min-h-0"
            >
              <option value="">Not rated</option>
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <p className="text-caption text-text-tertiary">
        {PRIORITY_RULE}.{" "}
        {score === null ? "Rate all three to score this idea." : `Score: ${score.toFixed(2)}.`}
      </p>
    </fieldset>
  );
}
