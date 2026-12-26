import type { ReadingStatus, TopicWithCounts } from "../../types/database";
import { yearFilterError, type UndatedMode } from "../../utils/paperYearFilter";
import { READING_STATUSES, readingStatusText } from "../../utils/readingStatus";
import { Input, Select } from "../ui/input";
import { SegmentedControl } from "../ui/SegmentedControl";
import { FilterField } from "../ui/Toolbar";
import type { PaperFilters } from "./usePaperList";

const STATUSES: { value: ReadingStatus | "all"; label: string }[] = [
  { value: "all", label: "Any" },
  ...READING_STATUSES.map((value) => ({ value, label: readingStatusText(value) })),
];

/** The paper list's filters, inside the toolbar's Filter popover. */
export function PaperFilterFields({ value, onChange, topics }: {
  value: PaperFilters;
  onChange: (next: PaperFilters) => void;
  topics: readonly TopicWithCounts[];
}) {
  const { year } = value;
  const error = yearFilterError(year);
  const setYear = (patch: Partial<typeof year>) => onChange({ ...value, year: { ...year, ...patch } });
  const bound = { inputMode: "numeric", maxLength: 4, "aria-invalid": Boolean(error), "aria-describedby": error ? "paper-year-error" : undefined } as const;
  return (
    <>
      <FilterField label="Status">
        <SegmentedControl label="Reading status" value={value.status} options={STATUSES} onChange={(status) => onChange({ ...value, status })} />
      </FilterField>
      <FilterField label="Topic">
        <Select aria-label="Topic" value={value.topic} onChange={(event) => onChange({ ...value, topic: event.target.value })} className="w-full">
          <option value="all">Any topic</option>
          <option value="unassigned">No topic</option>
          {topics.map((topic) => <option key={topic.id} value={topic.id}>{topic.name}</option>)}
        </Select>
      </FilterField>
      <FilterField label="Published">
        <div className="flex items-center gap-2">
          <Input {...bound} aria-label="From year" placeholder="From" value={year.from} onChange={(event) => setYear({ from: event.target.value })} />
          <span className="text-text-secondary">to</span>
          <Input {...bound} aria-label="To year" placeholder="Year" value={year.to} onChange={(event) => setYear({ to: event.target.value })} />
        </div>
        {error && <p id="paper-year-error" role="alert" className="text-small text-destructive">{error}</p>}
      </FilterField>
      <FilterField label="Papers with no year">
        <Select aria-label="Papers with no year" value={year.undated} onChange={(event) => setYear({ undated: event.target.value as UndatedMode })} className="w-full">
          <option value="hide">Leave out when a year is set</option>
          <option value="include">Always include</option>
          <option value="only">Show only these</option>
        </Select>
      </FilterField>
    </>
  );
}
