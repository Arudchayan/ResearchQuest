import type { Idea } from "../../types/database";
import { Field } from "../ui/Field";
import { Select } from "../ui/input";
import { Section } from "../ui/Section";
import { IDEA_RATING_FIELDS, PRIORITY_RULE, ideaPriorityScore } from "./ideaPriority";

/** Three optional ratings that give the "Priority" order of the list. Saved as they change. */
export function IdeaPriorityRatings({ idea, onChange }: { idea: Idea; onChange: (updates: Partial<Idea>) => void }) {
  const score = ideaPriorityScore(idea);
  return (
    <Section title="Priority">
      <div className="flex flex-wrap gap-3">
        {IDEA_RATING_FIELDS.map(({ key, label, scale }) => (
          <Field key={key} label={label}>
            <Select
              value={idea[key] ?? ""}
              onChange={(event) => onChange({ [key]: event.target.value ? Number(event.target.value) : null })}
              className="w-32"
            >
              <option value="">Not rated</option>
              {[1, 2, 3, 4, 5].map((rating) => <option key={rating} value={rating}>{rating}{scale[rating] && `, ${scale[rating]}`}</option>)}
            </Select>
          </Field>
        ))}
      </div>
      <p className="mt-2 text-caption text-text-secondary">
        {score === null ? `${PRIORITY_RULE}. Rate all three to order ideas by it.` : `${PRIORITY_RULE} = ${score.toFixed(2)}.`}
      </p>
    </Section>
  );
}
