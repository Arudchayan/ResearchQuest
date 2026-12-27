import { Archive, Inbox, Plus, RefreshCw, Rss } from "lucide-react";
import { useState } from "react";
import { useFeedItems } from "../../hooks/useFeedItems";
import { useFeedFilters } from "../../hooks/useFeedFilters";
import { useFeedPlace } from "../../hooks/useFeedPlace";
import {
  isInvalidDateRange,
  isUnfiltered,
  UNFILTERED,
} from "../../lib/feedFilters";
import { useFeedPromotionFlow } from "../../hooks/useFeedPromotionFlow";
import { useFeedPromotionDestinations } from "../../hooks/useFeedPromotionDestinations";
import { feedDestinationOf } from "../../lib/feedPromotions";
import { useFeedLeadCapture } from "../../hooks/useManualFeedLead";
import { useFeedSources } from "../../hooks/useFeedSources";
import { useAppStore } from "../../store/appStore";
import { navigateToView } from "../../lib/softNavigation";
import { feedSourceAttribution } from "../../utils/feedSources";
import { Button } from "../ui/button";
import { EmptyState } from "../ui/EmptyState";
import { PageHeader } from "../ui/PageHeader";
import { FeedFilterBar } from "./FeedFilterBar";
import { FeedItemCard } from "./FeedItemCard";
import { FeedShortlistExport, useFeedShortlist } from "./FeedShortlistExport";
import { FeedLeadForm } from "./FeedLeadForm";
import { FeedPromotionDialog } from "./FeedPromotionDialog";
import { FeedSourcesPanel } from "./FeedSourcesPanel";
import { useFeedTriageControls } from "../../hooks/useFeedTriageControls";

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
          ? "The inbox may still have items under other filters. New items are not ingested automatically."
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
  showingSources,
  onToggleSources,
  onRefresh,
}: {
  addingLead: boolean;
  onToggleAddLead: () => void;
  showingSources: boolean;
  onToggleSources: () => void;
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
      <button
        type="button"
        onClick={onToggleSources}
        aria-expanded={showingSources}
        aria-controls="feed-sources-panel"
        className={buttonClass}
      >
        <Rss className="h-4 w-4" aria-hidden="true" />
        Manage sources
      </button>
      <button type="button" onClick={onRefresh} className={buttonClass}>
        <RefreshCw className="h-4 w-4" aria-hidden="true" />
        Refresh
      </button>
    </div>
  );
}

function FeedListToolbar({
  summary,
  compact,
  onToggleCompact,
  onArchive,
  archiveDisabled,
  archiving,
}: {
  summary: string;
  compact: boolean;
  onToggleCompact: () => void;
  /** Null when this view has nothing bulk archive could touch. */
  onArchive: (() => void) | null;
  archiveDisabled: boolean;
  archiving: boolean;
}) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <p role="status" className="text-small text-text-secondary">{summary}</p>
        <Button
          type="button"
          size="sm"
          variant={compact ? "secondary" : "outline"}
          onClick={onToggleCompact}
          aria-pressed={compact}
          className="shrink-0 text-small"
        >
          Compact layout
        </Button>
      </div>
      {onArchive && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={onArchive}
          disabled={archiveDisabled}
          className="text-small"
        >
          <Archive className="h-3.5 w-3.5" aria-hidden="true" />
          {archiving ? "Archiving…" : "Archive all matching"}
        </Button>
      )}
    </div>
  );
}

function FeedItemsFooter({
  error,
  hasMore,
  loadingOlder,
  remaining,
  showEnd,
  onRetry,
  onLoadOlder,
}: {
  error: string | null;
  hasMore: boolean;
  loadingOlder: boolean;
  remaining: number;
  showEnd: boolean;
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
          data-feed-end
          onClick={onLoadOlder}
          disabled={loadingOlder}
          className="w-full rounded-xl border border-border-moderate bg-bg-surface px-3 py-2.5 text-small font-medium text-text-secondary shadow-sm transition-colors hover:border-border-strong hover:text-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus"
        >
          {loadingOlder ? "Loading older…" : `Load older (${remaining} remaining)`}
        </button>
      )}
      {showEnd && !hasMore && !error && (
        <button
          type="button"
          data-feed-end
          onClick={() => document.querySelector<HTMLElement>('[data-feed-bucket][aria-pressed="true"]')?.focus()}
          className="mx-auto block rounded-md text-caption font-medium text-text-secondary underline underline-offset-4 hover:text-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus"
        >
          End of list. Back to filters
        </button>
      )}
    </>
  );
}

export function FeedsView() {
  const [compactCards, setCompactCards] = useState(false);
  const [showingSources, setShowingSources] = useState(false);
  const userId = useAppStore((state) => state.user?.id);
  const { filters, applied, pending, change, reset } = useFeedFilters(userId);
  const feedSources = useFeedSources(userId);
  const sourcesLoaded = !feedSources.loading && feedSources.error === null;
  const {
    items,
    totalCount,
    counts,
    loading,
    loaded,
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
    triage,
    updateFeedLead,
  } = useFeedItems(userId, applied);
  const place = useFeedPlace(JSON.stringify([userId, applied]), {
    items,
    loaded,
    loadingOlder,
    hasMore,
    error,
    loadOlder: loadOlderFeedItems,
  });

  const shortlistBlocked = !userId || !loaded || loading || pending || Boolean(error) || archiving || items.some(item => isItemBusy(item.id)) || isInvalidDateRange(applied);
  const shortlist = useFeedShortlist({
    owner: userId, filters: applied, items, sources: feedSources.sources, sourcesLoaded,
    blocked: shortlistBlocked, loadingOlder,
  });
  const refresh = () => { shortlist.clear(); void refreshFeedItems(); };

  const leadCapture = useFeedLeadCapture(
    userId,
    feedSources.sources.map((candidate) => candidate.id),
    refresh,
  );

  const { promotion, requestPromotion, confirmPromotion, cancelPromotion } =
    useFeedPromotionFlow({ previewFeedPromotion, promoteFeedItem });
  const missingDestinations = useFeedPromotionDestinations(userId, items);

  const canArchiveMatching =
    totalCount > 0 && applied.status !== "archived" && applied.status !== "promoted";
  const controls = useFeedTriageControls(triage, applied.view, place.triage, updateFeedLead);
  const footer = (
    <FeedItemsFooter
      error={error}
      hasMore={hasMore}
      loadingOlder={loadingOlder}
      remaining={totalCount - items.length}
      showEnd={items.length > 0}
      onRetry={() => void retryFeedItems()}
      onLoadOlder={() => void loadOlderFeedItems()}
    />
  );
  const act = (action: (itemId: string) => Promise<unknown>) => (itemId: string) =>
    place.triage(itemId, () => action(itemId));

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
              showingSources={showingSources}
              onToggleSources={() => setShowingSources((open) => !open)}
              onRefresh={refresh}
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

        {/* Hidden rather than unmounted, so a half-typed source survives closing. */}
        <div id="feed-sources-panel" hidden={!showingSources}>
          <FeedSourcesPanel feedSources={feedSources} />
        </div>

        <FeedFilterBar
          filters={filters}
          counts={counts}
          sources={feedSources.sources}
          triage={triage}
          onChange={patch => { shortlist.clear(); change(patch); }}
          onReset={() => { shortlist.clear(); reset(); }}
        />

        <section aria-label="Feed items">
          <FeedListToolbar
            summary={loading
              ? "Loading feed items..."
              : `${items.length} of ${totalCount} item${totalCount === 1 ? "" : "s"}`}
            compact={compactCards}
            onToggleCompact={() => setCompactCards((prev) => !prev)}
            onArchive={canArchiveMatching ? () => void archiveMatchingFeedItems() : null}
            archiveDisabled={archiving || loading || pending || isInvalidDateRange(applied)}
            archiving={archiving}
          />

          <FeedShortlistExport shortlist={shortlist} filters={applied} />

          {loading ? (
            <div className="space-y-3" role="status" aria-live="polite">
              {[0, 1, 2].map((index) => (
                <div key={index} className="surface-card feed-card-fallback h-44 animate-pulse" />
              ))}
              <span className="sr-only">Loading feeds</span>
            </div>
          ) : items.length === 0 && !error ? (
            <div className="space-y-3">
              <div data-feed-end={hasMore ? undefined : true} tabIndex={-1}>
                <FeedsInboxEmpty
                  filtersNarrowed={!isUnfiltered(applied)}
                  onShowAll={() => { shortlist.clear(); change(UNFILTERED); }}
                />
              </div>
              {footer}
            </div>
          ) : (
            <div className="space-y-3">
              {items.map((item) => (
                <FeedItemCard
                  key={item.id}
                  item={item}
                  compact={compactCards}
                  actionItemId={isItemBusy(item.id) ? item.id : null}
                  shortlist={{ selected: shortlist.selectedIds.has(item.id), disabled: shortlistBlocked || loadingOlder || item.user_id !== userId || isItemBusy(item.id), onToggle: () => shortlist.toggle(item.id) }}
                  sourceAttribution={feedSourceAttribution(
                    item.source_id,
                    feedSources.sources,
                    sourcesLoaded,
                  )}
                  onArchive={act(archiveFeedItem)}
                  onRestore={act(restoreFeedItem)}
                  onMarkTriaged={act(markFeedItemTriaged)}
                  destination={feedDestinationOf(item, missingDestinations)}
                  onPromote={(itemId, target) => void requestPromotion({ id: itemId }, target)}
                  {...controls.cardProps}
                />
              ))}
              {footer}
            </div>
          )}
        </section>
      </div>
      {controls.dialog}
      {promotion && (
        <FeedPromotionDialog
          key={`${promotion.item.id}:${promotion.target}`}
          preview={promotion}
          busy={isItemBusy(promotion.item.id)}
          onConfirm={(options) => place.triage(promotion.item.id, () => confirmPromotion(options))}
          onClose={cancelPromotion}
        />
      )}
    </div>
  );
}
