import type { ReactNode } from "react";
import {
  FEED_ITEM_STATUSES,
  FEED_ITEM_TYPES,
  FEED_SOURCE_ALL,
  FEED_SOURCE_UNATTRIBUTED,
  isDefaultFeedFilters,
  isInvalidDateRange,
  type FeedFilters,
  type FeedStatusFilter,
  type FeedTypeFilter,
} from "../../lib/feedFilters";
import type { FeedStatusCounts } from "../../hooks/useFeedItems";
import type { FeedSource } from "../../types/database";
import { cn } from "../../lib/utils";

const TYPE_LABELS: Record<FeedTypeFilter, string> = {
  all: "All types",
  paper: "Papers",
  job: "Jobs",
  news: "News",
  custom: "Custom",
};

const STATUS_LABELS: Record<FeedStatusFilter, string> = {
  all: "All",
  new: "New",
  triaged: "Triaged",
  promoted: "Promoted",
  archived: "Archived",
};

const controlClass =
  "w-full min-w-0 rounded-lg border border-border-moderate bg-bg-surface px-3 py-2 text-small text-text-primary placeholder:text-text-tertiary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus";

function Field({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <label className={cn("block min-w-0 text-caption text-text-secondary", className)}>
      {label}
      <span className="mt-1 block">{children}</span>
    </label>
  );
}

const chipClass = (pressed: boolean) =>
  cn(
    "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-small font-medium transition-colors focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus",
    pressed
      ? "border-primary-500 bg-primary-500/10 text-text-primary"
      : "border-border-subtle bg-bg-surface text-text-secondary hover:border-border-moderate hover:text-text-primary",
  );

/** Lifecycle buckets: each shows its count under the other filters and selects itself. */
function FeedStatusBuckets({
  status,
  counts,
  onChange,
}: {
  status: FeedStatusFilter;
  counts: FeedStatusCounts | null;
  onChange: (next: FeedStatusFilter) => void;
}) {
  const total = counts && Object.values(counts).reduce((sum, count) => sum + count, 0);
  return (
    <div role="group" aria-label="Status" className="flex flex-wrap gap-2">
      {(["all", ...FEED_ITEM_STATUSES] as FeedStatusFilter[]).map((bucket) => {
        const count = bucket === "all" ? total : counts?.[bucket];
        return (
          <button
            key={bucket}
            type="button"
            onClick={() => onChange(bucket)}
            aria-pressed={status === bucket}
            data-feed-bucket
            className={chipClass(status === bucket)}
          >
            {STATUS_LABELS[bucket]}
            {" "}
            {count != null && <span className="text-caption tabular-nums">{count}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function FeedFilterBar({
  filters,
  counts,
  sources,
  triage,
  onChange,
  onReset,
}: {
  triage: boolean;
  filters: FeedFilters;
  counts: FeedStatusCounts | null;
  sources: readonly Pick<FeedSource, "id" | "name">[];
  onChange: (patch: Partial<FeedFilters>) => void;
  onReset: () => void;
}) {
  const { type, status, source, q, from, to } = filters;
  // A selected source that was just removed stays selectable so the view never
  // silently widens to another scope.
  const knownSource =
    source === FEED_SOURCE_ALL ||
    source === FEED_SOURCE_UNATTRIBUTED ||
    sources.some((candidate) => candidate.id === source);
  const invalidRange = isInvalidDateRange(filters);
  const dateInput = (value: string, key: "from" | "to") => (
    <input
      type="date"
      value={value}
      onChange={(event) => onChange({ [key]: event.target.value })}
      aria-label={`Published or received ${key}`}
      aria-invalid={invalidRange || undefined}
      aria-describedby={invalidRange ? "feed-date-error" : undefined}
      className={controlClass}
    />
  );
  return (
    <section className="surface-card space-y-3 p-3 sm:p-4" aria-label="Feed filters">
      <div className="flex flex-wrap justify-between gap-2">
        <FeedStatusBuckets status={status} counts={counts} onChange={(next) => onChange({ status: next })} />
        {triage && (
          <div role="group" aria-label="Set aside" className="flex gap-2">
            {(["pinned", "snoozed"] as const).map((view) => {
              const pressed = filters.view === view;
              return (
                <button
                  key={view}
                  type="button"
                  aria-pressed={pressed}
                  // Across statuses, and back to the usual queue when released.
                  onClick={() => onChange(pressed ? { view: "inbox", status: "new" } : { view, status: "all" })}
                  className={chipClass(pressed)}
                >
                  {view === "pinned" ? "Pinned" : "Snoozed"}
                </button>
              );
            })}
          </div>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-[2fr_1fr_1fr_1fr_1fr]">
        <Field label="Search titles and summaries" className="col-span-2 lg:col-span-1">
          <input
            type="search"
            value={q}
            onChange={(event) => onChange({ q: event.target.value })}
            className={controlClass}
          />
        </Field>
        <Field label="Type">
          <select
            aria-label="Filter by type"
            value={type}
            onChange={(event) => onChange({ type: event.target.value as FeedTypeFilter })}
            className={controlClass}
          >
            {(["all", ...FEED_ITEM_TYPES] as FeedTypeFilter[]).map((option) => (
              <option key={option} value={option}>{TYPE_LABELS[option]}</option>
            ))}
          </select>
        </Field>
        <Field label="Source">
          <select
            aria-label="Filter by source"
            value={source}
            onChange={(event) => onChange({ source: event.target.value })}
            className={controlClass}
          >
            <option value={FEED_SOURCE_ALL}>All sources</option>
            {sources.map((candidate) => (
              <option key={candidate.id} value={candidate.id}>{candidate.name}</option>
            ))}
            <option value={FEED_SOURCE_UNATTRIBUTED}>Unattributed</option>
            {!knownSource && <option value={source}>Removed source</option>}
          </select>
        </Field>
        <Field label="Dated from">{dateInput(from, "from")}</Field>
        <Field label="Dated to">{dateInput(to, "to")}</Field>
      </div>
      {invalidRange && (
        <p id="feed-date-error" role="alert" className="text-caption text-destructive">
          The “from” date must be on or before the “to” date.
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 text-caption text-text-tertiary">
        <p>Dates are publication dates, or arrival dates for leads without one.</p>
        {!isDefaultFeedFilters(filters) && (
          <button
            type="button"
            onClick={onReset}
            className="rounded-md font-medium text-text-secondary underline underline-offset-4 hover:text-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus"
          >
            Reset filters
          </button>
        )}
      </div>
    </section>
  );
}
