import { Input } from "../ui/input";
import {
  yearFilterError,
  type PaperYearFilter,
  type UndatedMode,
} from "../../utils/paperYearFilter";

interface PaperYearFilterControlsProps {
  value: PaperYearFilter;
  onChange: (next: PaperYearFilter) => void;
}

/** Inclusive start/end publication year plus how undated papers are handled. */
export function PaperYearFilterControls({ value, onChange }: PaperYearFilterControlsProps) {
  const error = yearFilterError(value);
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Publication year range">
      <label htmlFor="papers-year-from" className="sr-only">From year</label>
      <Input
        id="papers-year-from"
        inputMode="numeric"
        maxLength={4}
        placeholder="From year"
        value={value.from}
        onChange={(e) => onChange({ ...value, from: e.target.value })}
        aria-invalid={!!error}
        aria-describedby={error ? "papers-year-error" : undefined}
        className="w-28 bg-bg-base text-small"
      />
      <span aria-hidden="true" className="text-text-tertiary">–</span>
      <label htmlFor="papers-year-to" className="sr-only">To year</label>
      <Input
        id="papers-year-to"
        inputMode="numeric"
        maxLength={4}
        placeholder="To year"
        value={value.to}
        onChange={(e) => onChange({ ...value, to: e.target.value })}
        aria-invalid={!!error}
        aria-describedby={error ? "papers-year-error" : undefined}
        className="w-28 bg-bg-base text-small"
      />
      <select
        value={value.undated}
        onChange={(e) => onChange({ ...value, undated: e.target.value as UndatedMode })}
        className="min-h-11 cursor-pointer rounded-control border border-border-moderate bg-bg-base px-3 py-2 text-small text-text-primary focus:outline-hidden focus:ring-2 focus:ring-focus md:min-h-0"
        aria-label="Undated papers"
      >
        <option value="hide">Undated: hide when filtering</option>
        <option value="include">Undated: include</option>
        <option value="only">Undated: only</option>
      </select>
      {error && (
        <p id="papers-year-error" role="alert" className="w-full text-small text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
