import { Archive, Inbox, Plus, RefreshCw } from "lucide-react";
import { useState } from "react";
import {
  FEED_ITEM_STATUSES,
  FEED_SOURCE_ALL,
  FEED_SOURCE_UNATTRIBUTED,
  type FeedSourceFilter,
  FEED_ITEM_TYPES,
  type FeedStatusFilter,
  type FeedTypeFilter,
  useFeedItems,
} from "../../hooks/useFeedItems";
import { useFeedPromotionFlow } from "../../hooks/useFeedPromotionFlow";
import { useFeedPromotionDestinations } from "../../hooks/useFeedPromotionDestinations";
import { feedDestinationOf } from "../../lib/feedPromotions";
import { useFeedLeadCapture } from "../../hooks/useManualFeedLead";
import { useFeedSources } from "../../hooks/useFeedSources";
import { useAppStore } from "../../store/appStore";
import type { FeedSource } from "../../types/database";
import { cn } from "../../lib/utils";
import { navigateToView } from "../../lib/softNavigation";
import { feedSourceAttribution } from "../../utils/feedSources";
import { Button } from "../ui/button";
import { EmptyState } from "../ui/EmptyState";
import { PageHeader } from "../ui/PageHeader";
import { FeedItemCard } from "./FeedItemCard";
import { FeedLeadForm } from "./FeedLeadForm";
import { FeedPromotionDialog } from "./FeedPromotionDialog";
import { FeedSourcesPanel } from "./FeedSourcesPanel";

const TYPE_LABELS: Record<FeedTypeFilter, string> = {
  all: "All types",
  paper: "Papers",
  job: "Jobs",
  news: "News",
  custom: "Custom",
};

const STATUS_LABELS: Record<FeedStatusFilter, string> = {
  all: "All statuses",
  new: "New",
  triaged: "Triaged",
  archived: "Archived",
  promoted: "Promoted",
};

function FeedSourceFilterSelect({
  source,
  sources,
  onChange,
}: {
  source: FeedSourceFilter;
  sources: readonly Pick<FeedSource, "id" | "name">[];
  onChange: (next: FeedSourceFilter) => void;
}) {
  // A selected source that was just removed stays selectable so the view never
  // silently widens to another scope.
  const known =
    source === FEED_SOURCE_ALL ||
    source === FEED_SOURCE_UNATTRIBUTED ||
    sources.some((candidate) => candidate.id === source);
  return (
    <div>
      <h2 className="section-kicker">
        <label htmlFor="feed-source-filter">Source</label>
      </h2>
      <select
        id="feed-source-filter"
        aria-label="Filter by source"
        value={source}
        onChange={(event) => onChange(event.target.value)}
        className="mt-2 rounded-lg border border-border-moderate bg-bg-surface px-3 py-2 text-small text-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus"
      >
        <option value={FEED_SOURCE_ALL}>All sources</option>
        {sources.map((candidate) => (
          <option key={candidate.id} value={candidate.id}>
            {candidate.name}
          </option>
        ))}
        <option value={FEED_SOURCE_UNATTRIBUTED}>Unattributed</option>
        {!known && <option value={source}>Removed source</option>}
      </select>
    </div>
  );
}

function FeedFilterBar({
  type,
  status,
  source,
  sources,
  onTypeChange,
  onStatusChange,
  onSourceChange,
}: {
  type: FeedTypeFilter;
  status: FeedStatusFilter;
  source: FeedSourceFilter;
  sources: readonly Pick<FeedSource, "id" | "name">[];
  onTypeChange: (next: FeedTypeFilter) => void;
  onStatusChange: (next: FeedStatusFilter) => void;
  onSourceChange: (next: FeedSourceFilter) => void;
}) {
  return (
    <div className="space-y-4">
      <div>
        <h2 className="section-kicker">
          Type
        </h2>
        <div className="mt-2 flex flex-wrap gap-2">
          {(["all", ...FEED_ITEM_TYPES] as FeedTypeFilter[]).map((filter) => (
            <button
              key={filter}
              type="button"
              onClick={() => onTypeChange(filter)}
              className={cn(
                "rounded-full border px-3 py-1.5 text-small font-medium transition-colors focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus",
                type === filter
                  ? "border-accent bg-accent-soft text-accent-strong"
                  : "border-border-subtle bg-bg-surface text-text-secondary hover:border-border-moderate hover:text-text-primary",
              )}
              aria-pressed={type === filter}
            >
              {TYPE_LABELS[filter]}
            </button>
          ))}
        </div>
      </div>

      <div>
        <h2 className="section-kicker">
          Status
        </h2>
        <div className="mt-2 flex flex-wrap gap-2">
          {(["all", ...FEED_ITEM_STATUSES] as FeedStatusFilter[]).map(
            (filter) => (
              <button
                key={filter}
                type="button"
                onClick={() => onStatusChange(filter)}
                className={cn(
                  "rounded-full border px-3 py-1.5 text-small font-medium transition-colors focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus",
                  status === filter
                    ? "border-accent bg-accent-soft text-accent-strong"
                    : "border-border-subtle bg-bg-surface text-text-secondary hover:border-border-moderate hover:text-text-primary",
                )}
                aria-pressed={status === filter}
              >
                {STATUS_LABELS[filter]}
              </button>
            ),
          )}
        </div>
      </div>

      <FeedSourceFilterSelect
        source={source}
        sources={sources}
        onChange={onSourceChange}
      />
    </div>
  );
}

function FeedsInboxEmpty({
  filtersNarrowed,
  onShowAll,
}: {
  readonly filtersNarrowed: boolean;
  readonly onShowAll: () => void;
}) {
  return (
    <EmptyState
      className="surface-card border-dashed"
      icon={<Inbox className="h-5 w-5" />}
      title={
        filtersNarrowed
          ? "Nothing matches these filters"
          : "Nothing to triage"
      }
      description={
        filtersNarrowed
          ? "The inbox may still have items under other types or statuses. New items are not ingested automatically."
          : "Sources are metadata only — nothing arrives on its own. Promote is how feed items become papers, tasks, or notes. The library still works without an inbox."
      }
      action={
        <>
          {filtersNarrowed ? (
            <Button type="button" onClick={onShowAll}>
              Show all
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            onClick={() => navigateToView("papers")}
          >
            Open Papers
          </Button>
        </>
      }
    />
  );
}

function FeedHeaderActions({
  addingLead,
  onToggleAddLead,
  onRefresh,
}: {
  addingLead: boolean;
  onToggleAddLead: () => void;
  onRefresh: () => void;
}) {
  const buttonClass =
    "inline-flex items-center justify-center gap-2 rounded-lg border border-border-moderate bg-bg-surface px-3 py-2 text-small font-medium text-text-secondary shadow-sm transition-colors hover:border-border-strong hover:text-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={onToggleAddLead}
        aria-expanded={addingLead}
        className={buttonClass}
      >
        <Plus className="h-4 w-4" aria-hidden="true" />
        Add lead
      </button>
      <button type="button" onClick={onRefresh} className={buttonClass}>
        <RefreshCw className="h-4 w-4" aria-hidden="true" />
        Refresh
      </button>
    </div>
  );
}

function FeedArchiveMatching({
  olderThanDays,
  onOlderThanDaysChange,
  invalid,
  onArchive,
  disabled,
  archiving,
}: {
  olderThanDays: string;
  onOlderThanDaysChange: (next: string) => void;
  invalid: boolean;
  onArchive: () => void;
  disabled: boolean;
  archiving: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="flex items-center gap-1.5 text-caption text-text-secondary">
        Older than
        <input
          type="number"
          min={1}
          inputMode="numeric"
          value={olderThanDays}
          onChange={(event) => onOlderThanDaysChange(event.target.value)}
          placeholder="days"
          aria-label="Archive items older than N days"
          aria-invalid={invalid}
          aria-describedby={invalid ? "feed-archive-age-error" : undefined}
          className="w-16 rounded-lg border border-border-moderate bg-bg-surface px-2 py-1 text-caption text-text-primary shadow-sm"
        />
        days
      </label>
      <button
        type="button"
        onClick={onArchive}
        disabled={disabled}
        className="inline-flex items-center gap-1.5 rounded-lg border border-border-moderate bg-bg-surface px-2.5 py-1.5 text-caption font-medium text-text-secondary shadow-sm transition-colors hover:border-border-strong hover:text-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus"
      >
        <Archive className="h-3.5 w-3.5" aria-hidden="true" />
        {archiving ? "Archiving…" : "Archive all matching"}
      </button>
      {invalid && (
        <p id="feed-archive-age-error" role="alert" className="basis-full text-caption text-destructive">
          Enter a whole number of days, 1 or more, or clear the field to archive matching items of any age.
        </p>
      )}
    </div>
  );
}

function FeedItemsFooter({
  error,
  hasMore,
  loadingOlder,
  remaining,
  onRetry,
  onLoadOlder,
}: {
  error: string | null;
  hasMore: boolean;
  loadingOlder: boolean;
  remaining: number;
  onRetry: () => void;
  onLoadOlder: () => void;
}) {
  return (
    <>
      {error && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-border-moderate bg-bg-surface px-3 py-2">
          <p className="text-small text-text-secondary" role="alert">
            {error}
          </p>
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-border-moderate bg-bg-surface px-3 py-2 text-small font-medium text-text-secondary shadow-sm transition-colors hover:border-border-strong hover:text-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Retry
          </button>
        </div>
      )}
      {hasMore && !error && (
        <button
          type="button"
          onClick={onLoadOlder}
          disabled={loadingOlder}
          className="w-full rounded-xl border border-border-moderate bg-bg-surface px-3 py-2.5 text-small font-medium text-text-secondary shadow-sm transition-colors hover:border-border-strong hover:text-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus"
        >
          {loadingOlder ? "Loading older…" : `Load older (${remaining} remaining)`}
        </button>
      )}
    </>
  );
}

type OlderThanDays =
  | { kind: "any" }
  | { kind: "days"; days: number }
  | { kind: "invalid" };

/** A blank field means every age; anything else must be a whole number of days >= 1. */
function parseOlderThanDays(text: string): OlderThanDays {
  if (text.trim() === "") return { kind: "any" };
  const parsed = Number(text);
  return Number.isInteger(parsed) && parsed >= 1
    ? { kind: "days", days: parsed }
    : { kind: "invalid" };
}

export function FeedsView() {
  const [type, setType] = useState<FeedTypeFilter>("all");
  const [status, setStatus] = useState<FeedStatusFilter>("new");
  const [source, setSource] = useState<FeedSourceFilter>(FEED_SOURCE_ALL);
  const [olderThanDays, setOlderThanDays] = useState("");
  const [compactCards, setCompactCards] = useState(false);
  const userId = useAppStore((state) => state.user?.id);
  const feedSources = useFeedSources(userId);
  const sourcesLoaded = !feedSources.loading && feedSources.error === null;
  const {
    items,
    totalCount,
    loading,
    loadingOlder,
    hasMore,
    error,
    archiving,
    isItemBusy,
    refreshFeedItems,
    retryFeedItems,
    archiveFeedItem,
    restoreFeedItem,
    markFeedItemTriaged,
    promoteFeedItem,
    previewFeedPromotion,
    loadOlderFeedItems,
    archiveMatchingFeedItems,
  } = useFeedItems(userId, { type, status, source });

  const leadCapture = useFeedLeadCapture(
    userId,
    feedSources.sources.map((candidate) => candidate.id),
    () => void refreshFeedItems(),
  );

  const { promotion, requestPromotion, confirmPromotion, cancelPromotion } =
    useFeedPromotionFlow({ previewFeedPromotion, promoteFeedItem });
  const missingDestinations = useFeedPromotionDestinations(userId, items);

  const olderThan = parseOlderThanDays(olderThanDays);
  const handleArchiveAllMatching = () => {
    if (olderThan.kind === "invalid") return;
    void archiveMatchingFeedItems(olderThan.kind === "days" ? olderThan.days : null);
  };

  const canArchiveMatching =
    totalCount > 0 && status !== "archived" && status !== "promoted";

  return (
    <div className="min-h-full bg-bg-base p-4 sm:p-6 lg:p-8">
      <div className="mx-auto flex max-w-5xl flex-col gap-6">
        <PageHeader
          title={
            <span className="inline-flex items-center gap-2">
              <Inbox className="h-5 w-5 text-primary-500" aria-hidden="true" />
              Feeds
            </span>
          }
          description="Triage incoming leads and turn them into papers, tasks, or notes."
          actions={
            <FeedHeaderActions
              addingLead={leadCapture.open}
              onToggleAddLead={() => leadCapture.setOpen((open) => !open)}
              onRefresh={() => void refreshFeedItems()}
            />
          }
        />

        <div
          role="note"
          aria-label="Feeds alpha notice"
          className="rounded-xl border border-gold-strong/30 bg-gold-soft px-4 py-3 text-small text-text-secondary"
        >
          <strong className="font-semibold text-text-primary">Alpha:</strong>{" "}
          Items arrive from a connected agent or API key, or you can add a lead
          by hand, even without a linked source.
          Adding a source does not start automatic RSS ingestion.
        </div>

        {leadCapture.open && (
          <FeedLeadForm
            sources={feedSources.sources}
            saving={leadCapture.saving}
            onSave={leadCapture.save}
            onCancel={() => leadCapture.setOpen(false)}
          />
        )}

        <FeedSourcesPanel feedSources={feedSources} />

        <section
          className="surface-card p-4 sm:p-5"
          aria-label="Feed filters"
        >
          <FeedFilterBar
            type={type}
            status={status}
            source={source}
            sources={feedSources.sources}
            onTypeChange={setType}
            onStatusChange={setStatus}
            onSourceChange={setSource}
          />
        </section>

        <section aria-label="Feed items">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <p role="status" className="text-small text-text-secondary">
                {loading
                  ? "Loading feed items..."
                  : `${items.length} of ${totalCount} item${totalCount === 1 ? "" : "s"}`}
              </p>
              <Button
                type="button"
                size="sm"
                variant={compactCards ? "secondary" : "outline"}
                onClick={() => setCompactCards((prev) => !prev)}
                aria-pressed={compactCards}
                className="shrink-0 text-small"
              >
                Compact layout
              </Button>
            </div>
            {canArchiveMatching && (
              <FeedArchiveMatching
                olderThanDays={olderThanDays}
                onOlderThanDaysChange={setOlderThanDays}
                invalid={olderThan.kind === "invalid"}
                onArchive={handleArchiveAllMatching}
                disabled={archiving || loading || olderThan.kind === "invalid"}
                archiving={archiving}
              />
            )}
          </div>

          {loading ? (
            <div className="space-y-3" role="status" aria-live="polite">
              {[0, 1, 2].map((index) => (
                <div key={index} className="surface-card feed-card-fallback h-44 animate-pulse" />
              ))}
              <span className="sr-only">Loading feeds</span>
            </div>
          ) : items.length === 0 && !error ? (
            <FeedsInboxEmpty
              filtersNarrowed={type !== "all" || status !== "all" || source !== FEED_SOURCE_ALL}
              onShowAll={() => {
                setType("all");
                setStatus("all");
                setSource(FEED_SOURCE_ALL);
              }}
            />
          ) : (
            <div className="space-y-3">
              {items.map((item) => (
                <FeedItemCard
                  key={item.id}
                  item={item}
                  compact={compactCards}
                  actionItemId={isItemBusy(item.id) ? item.id : null}
                  sourceAttribution={feedSourceAttribution(
                    item.source_id,
                    feedSources.sources,
                    sourcesLoaded,
                  )}
                  onArchive={archiveFeedItem}
                  onRestore={restoreFeedItem}
                  onMarkTriaged={markFeedItemTriaged}
                  destination={feedDestinationOf(item, missingDestinations)}
                  onPromote={(itemId, target) => void requestPromotion({ id: itemId }, target)}
                />
              ))}
              <FeedItemsFooter
                error={error}
                hasMore={hasMore}
                loadingOlder={loadingOlder}
                remaining={totalCount - items.length}
                onRetry={() => void retryFeedItems()}
                onLoadOlder={() => void loadOlderFeedItems()}
              />
            </div>
          )}
        </section>
      </div>
      {promotion && (
        <FeedPromotionDialog
          key={`${promotion.item.id}:${promotion.target}`}
          preview={promotion}
          busy={isItemBusy(promotion.item.id)}
          onConfirm={confirmPromotion}
          onClose={cancelPromotion}
        />
      )}
    </div>
  );
}
