import type { TopicWithCounts } from "../../types/database";
import { Select } from "../ui/input";
import { SegmentedControl } from "../ui/SegmentedControl";
import { FilterField } from "../ui/Toolbar";
import { EVIDENCE_FILTERS, type IdeaFilters } from "./ideaFilters";
import type { IdeaLayout } from "./ideaPlace";
import { IDEA_STAGES } from "./ideaStages";

export const LayoutChoice = ({ value, onChange }: { value: IdeaLayout; onChange: (next: IdeaLayout) => void }) => (
  <SegmentedControl label="Layout" value={value} onChange={onChange} options={[{ value: "list", label: "List" }, { value: "board", label: "Board" }]} />
);

/** The filters of the ideas, inside the toolbar's Filter popover. */
export function IdeaFilterFields({ value, onChange, topics }: {
  value: IdeaFilters;
  onChange: (next: IdeaFilters) => void;
  topics: readonly TopicWithCounts[];
}) {
  const bind = <K extends "stage" | "topic" | "evidence">(field: K) => ({
    value: value[field],
    onChange: (event: { target: { value: string } }) => onChange({ ...value, [field]: event.target.value }),
    className: "w-full",
  });
  return (
    <>
      <FilterField label="Stage">
        <Select aria-label="Stage" {...bind("stage")}>
          <option value="all">Any stage</option>
          {IDEA_STAGES.map((stage) => <option key={stage} value={stage}>{stage}</option>)}
        </Select>
      </FilterField>
      <FilterField label="Topic">
        <Select aria-label="Topic" {...bind("topic")}>
          <option value="all">Any topic</option>
          {topics.map((topic) => <option key={topic.id} value={topic.id}>{topic.name}</option>)}
        </Select>
      </FilterField>
      <FilterField label="Evidence">
        <Select aria-label="Evidence" {...bind("evidence")}>
          <option value="all">Any evidence</option>
          {Object.entries(EVIDENCE_FILTERS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </Select>
      </FilterField>
      <FilterField label="Review">
        <SegmentedControl label="Review" value={value.review} onChange={(review) => onChange({ ...value, review })}
          options={[{ value: "all", label: "Any" }, { value: "due", label: "Due" }, { value: "scheduled", label: "Planned" }]} />
      </FilterField>
      <FilterField label="Show">
        <SegmentedControl label="Show" value={value.archived} onChange={(archived) => onChange({ ...value, archived })}
          options={[{ value: "active", label: "Active" }, { value: "archived", label: "Archived" }]} />
      </FilterField>
    </>
  );
}
