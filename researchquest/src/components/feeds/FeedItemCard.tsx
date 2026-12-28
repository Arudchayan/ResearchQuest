import { useId, useLayoutEffect, useRef, useState } from "react";
import {
  Archive,
  BookOpen,
  Briefcase,
  Check,
  CheckSquare,
  ExternalLink,
  FileText,
  Newspaper,
  Pin,
  Sparkles,
  Undo2,
} from "lucide-react";
import { cn } from "../../lib/utils";
import type { FeedItem, FeedItemType, FeedPromoteTarget } from "../../types/database";
import type { FeedDestination } from "../../lib/feedPromotions";
import type { FeedSourceAttribution } from "../../utils/feedSources";
import { isValidUrl } from "../../utils/security";
import { feedLeadDomId } from "../../hooks/useFeedPlace";
import { isSnoozed } from "../../lib/feedFilters";
import { DISMISS_REASONS, feedIntakeLabel } from "../../lib/feedTriage";
import { Button } from "../ui/button";

const TYPE_LABELS: Record<FeedItemType, string> = {
  paper: "Paper",
  job: "Job",
  news: "News",
  custom: "Custom",
};

const TARGET_LABELS: Record<FeedPromoteTarget, string> = {
  paper: "Paper",
  task: "Task",
  note: "Note",
};

const TYPE_CHIP_STYLES: Record<FeedItemType, string> = {
  paper: "bg-bg-elevated text-text-secondary",
  job: "bg-bg-elevated text-text-secondary",
  news: "bg-bg-elevated text-text-secondary",
  custom: "bg-bg-elevated text-text-secondary",
};

const STATUS_CHIP_STYLES: Record<string, string> = {
  new: "bg-primary-50 text-primary-500",
  triaged: "bg-bg-elevated text-text-secondary",
  archived: "bg-bg-elevated text-text-tertiary",
  promoted: "bg-success-bg text-success",
};

function FeedTypeIcon({ type }: { type: FeedItemType }) {
  switch (type) {
    case "paper":
      return <BookOpen className="h-4 w-4" aria-hidden="true" />;
    case "job":
      return <Briefcase className="h-4 w-4" aria-hidden="true" />;
    case "news":
      return <Newspaper className="h-4 w-4" aria-hidden="true" />;
    case "custom":
      return <Sparkles className="h-4 w-4" aria-hidden="true" />;
  }
}

function PromoteIcon({ target }: { target: FeedPromoteTarget }) {
  switch (target) {
    case "paper":
      return <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />;
    case "task":
      return <CheckSquare className="h-3.5 w-3.5" aria-hidden="true" />;
    case "note":
      return <FileText className="h-3.5 w-3.5" aria-hidden="true" />;
  }
}

function formatFeedDate(value?: string | null) {
  if (!value) {
    return null;
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return null;
  }

  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

/** Clamped summary with a disclosure button, shown only when the clamp hides text. */
function FeedSummary({ compact, summary }: { compact: boolean; summary: string }) {
  const [expanded, setExpanded] = useState(false);
  const [truncated, setTruncated] = useState(false);
  const textRef = useRef<HTMLParagraphElement>(null);
  const summaryId = useId();

  useLayoutEffect(() => {
    const element = textRef.current;
    // While expanded the text is unclamped, so keep the last collapsed reading.
    if (!element || expanded) return;
    const measure = () => setTruncated(element.scrollHeight - element.clientHeight > 1);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [expanded, summary, compact]);

  const clampClass = compact ? "line-clamp-3 text-caption" : "line-clamp-4 text-small";
  return (
    <>
      <p
        id={summaryId}
        ref={textRef}
        className={cn(
          "whitespace-pre-line text-text-secondary leading-relaxed",
          !expanded && clampClass,
        )}
      >
        {summary}
      </p>
      {(truncated || expanded) && (
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          aria-expanded={expanded}
          aria-controls={summaryId}
          className="inline-flex items-center rounded-md text-caption font-medium text-text-secondary underline underline-offset-4 hover:text-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus"
        >
          {expanded ? "Show less" : "Show full summary"}
        </button>
      )}
    </>
  );
}

function FeedSourceAttributionLine({
  attribution,
  intake,
}: {
  attribution?: FeedSourceAttribution;
  intake: string | null;
}) {
  if (!attribution && !intake) return null;
  return (
    <p
      className="text-caption text-text-tertiary"
      data-source-state={attribution?.state}
    >
      {attribution && (
        <>
          Source:{" "}
          <span
            className={cn(
              "font-medium",
              attribution.state === "known" ? "text-text-secondary" : "italic",
            )}
          >
            {attribution.label}
          </span>
        </>
      )}
      {intake && `${attribution ? " · " : ""}${intake}`}
    </p>
  );
}

/** What the owner recorded about the lead, shown before any decision on it. */
function FeedTriageLines({ item }: { item: FeedItem }) {
  const reason = item.status === "archived" && item.dismiss_reason;
  const snoozed = isSnoozed(item);
  if (!reason && !snoozed && !item.triage_note) return null;
  return (
    <div className="space-y-1 text-caption text-text-secondary">
      {reason && <p>Dismissed: {DISMISS_REASONS[reason]}</p>}
      {snoozed && <p>Snoozed until {formatFeedDate(`${item.snoozed_until}T00:00:00`)}</p>}
      {item.triage_note && (
        <p className="line-clamp-4 whitespace-pre-line wrap-break-word">My note: {item.triage_note}</p>
      )}
    </div>
  );
}

function FeedDestinationLine({
  destination,
  title,
}: {
  destination?: FeedDestination | null;
  title: string;
}) {
  if (!destination) return null;
  if (destination.kind === "open") {
    return (
      <a
        href={destination.href}
        aria-label={`Open saved ${TARGET_LABELS[destination.target]} for ${title}`}
        className="inline-flex items-center gap-1 text-caption font-medium text-primary-500 underline underline-offset-4 hover:text-primary-600"
      >
        Open saved {TARGET_LABELS[destination.target]}
      </a>
    );
  }
  return (
    <p className="text-caption font-medium text-text-tertiary" role="status">
      {destination.kind === "missing"
        ? `Saved ${TARGET_LABELS[destination.target]} is no longer available`
        : "Saved destination was not recorded"}
    </p>
  );
}

function FeedSourceLink({
  compact,
  url,
}: {
  compact: boolean;
  url?: string | null;
}) {
  if (compact || !url) {
    return null;
  }

  if (!isValidUrl(url)) {
    return (
      <span className="inline-flex items-center gap-1 text-caption font-medium text-text-tertiary">
        Open source
      </span>
    );
  }

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 text-caption font-medium text-primary-500 underline underline-offset-4 hover:text-primary-600"
    >
      Open source
      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
    </a>
  );
}

/** Promotion is final for a lead, like bulk archive: promoted leads are not archivable. */
function FeedArchiveButton({
  item,
  disabled,
  onArchive,
}: {
  item: FeedItem;
  disabled: boolean;
  onArchive?: (itemId: string) => void | Promise<unknown>;
}) {
  if (!onArchive || item.status === "archived" || item.status === "promoted") return null;
  return (
    <Button
      type="button"
      onClick={() => void onArchive(item.id)}
      disabled={disabled}
      variant="outline"
      aria-label={`Archive ${item.title}`}
    >
      <Archive className="h-3.5 w-3.5" aria-hidden="true" />
      Archive
    </Button>
  );
}

function FeedRestoreButton({
  item,
  disabled,
  onRestore,
}: {
  item: FeedItem;
  disabled: boolean;
  onRestore?: (itemId: string) => void | Promise<unknown>;
}) {
  if (!onRestore || item.status !== "archived") return null;
  return (
    <Button
      type="button"
      onClick={() => void onRestore(item.id)}
      disabled={disabled}
      variant="outline"
      aria-label={`Restore ${item.title} to New`}
    >
      <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
      Restore to New
    </Button>
  );
}

function FeedPinButton({ item, onPin }: { item: FeedItem; onPin?: ((item: FeedItem) => void) | undefined }) {
  if (!onPin) return null;
  return (
    <button
      type="button"
      // Not disabled while saving: that would drop keyboard focus.
      onClick={() => onPin(item)}
      aria-pressed={!!item.pinned_at}
      aria-label={`Pin ${item.title}`}
      title={item.pinned_at ? "Unpin" : "Pin"}
      className="-m-2 shrink-0 rounded-control p-2 text-text-tertiary hover:text-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus"
    >
      <Pin className={cn("h-4 w-4", item.pinned_at && "fill-current text-primary-500")} aria-hidden="true" />
    </button>
  );
}

function FeedDetailsButton({
  item,
  disabled,
  onDetails,
}: {
  item: FeedItem;
  disabled: boolean;
  onDetails?: ((item: FeedItem) => void) | undefined;
}) {
  if (!onDetails) return null;
  return (
    <button
      type="button"
      onClick={() => onDetails(item)}
      disabled={disabled}
      aria-haspopup="dialog"
      aria-label={`Triage details for ${item.title}`}
      className="rounded-md px-1 text-caption font-medium text-text-secondary underline underline-offset-4 hover:text-text-primary disabled:opacity-50 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus"
    >
      Details
    </button>
  );
}

interface FeedItemCardProps {
  item: FeedItem;
  compact?: boolean;
  actionItemId?: string | null;
  sourceAttribution?: FeedSourceAttribution;
  destination?: FeedDestination | null;
  onArchive?: (itemId: string) => void | Promise<unknown>;
  onRestore?: (itemId: string) => void | Promise<unknown>;
  onMarkTriaged?: (itemId: string) => void | Promise<unknown>;
  onPromote?: (
    itemId: string,
    target: FeedPromoteTarget,
  ) => void | Promise<unknown>;
  /** Present when the database can store pins, notes and snooze. */
  onPin?: (item: FeedItem) => void;
  onDetails?: (item: FeedItem) => void;
  className?: string;
}

export function FeedItemCard({
  item,
  compact = false,
  actionItemId,
  sourceAttribution,
  destination,
  onArchive,
  onRestore,
  onMarkTriaged,
  onPromote,
  onPin,
  onDetails,
  className,
}: FeedItemCardProps) {
  const isBusy = actionItemId === item.id;
  const titleId = useId();
  const dateLabel = formatFeedDate(item.published_at ?? item.created_at);
  const isArchived = item.status === "archived";
  const isPromoted = item.status === "promoted";
  const promoteTargets: FeedPromoteTarget[] = ["paper", "task", "note"];

  return (
    <article
      id={feedLeadDomId(item.id)}
      data-feed-lead={item.id}
      tabIndex={-1}
      aria-labelledby={titleId}
      className={cn(
        "border-b border-border-subtle py-4 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus",
        compact && "py-3",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded-control px-1.5 text-caption font-semibold ${TYPE_CHIP_STYLES[item.type]}`}
            >
              <FeedTypeIcon type={item.type} />
              {TYPE_LABELS[item.type]}
            </span>
            <span className={`inline-flex items-center gap-1 rounded-control px-1.5 text-caption font-semibold capitalize ${STATUS_CHIP_STYLES[item.status] ?? STATUS_CHIP_STYLES.new}`}>
              {item.status}
            </span>
            {dateLabel && (
              <time
                className="text-caption text-text-tertiary"
                dateTime={item.published_at ?? item.created_at}
              >
                {item.published_at ? "Published" : "Received"} {dateLabel}
              </time>
            )}
          </div>

          <h3
            id={titleId}
            className={cn(
              "font-serif font-semibold text-text-primary",
              compact ? "line-clamp-2 text-small" : "text-row",
            )}
          >
            {item.title}
          </h3>

          {item.summary && <FeedSummary compact={compact} summary={item.summary} />}

          <FeedSourceAttributionLine attribution={sourceAttribution} intake={feedIntakeLabel(item)} />
          <FeedTriageLines item={item} />

          <FeedSourceLink compact={compact} url={item.url} />
          <FeedDestinationLine destination={destination} title={item.title} />
        </div>
        <FeedPinButton item={item} onPin={onPin} />
      </div>

        <div
          className={cn(
            "mt-3 flex flex-wrap items-center gap-2",
            compact && "gap-1.5",
          )}
      >
        <FeedArchiveButton item={item} disabled={isBusy} onArchive={onArchive} />

        <FeedRestoreButton item={item} disabled={isBusy} onRestore={onRestore} />

        {onMarkTriaged && item.status === "new" && (
          <Button
            type="button"
            onClick={() => void onMarkTriaged(item.id)}
            disabled={isBusy}
            variant="outline"
            aria-label={`Triage: ${item.title}`}
          >
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
            Triage
          </Button>
        )}

        {!isArchived && !isPromoted && onPromote && (
          <div className="flex flex-wrap items-center gap-1.5">
            {promoteTargets.map((target) => (
              <Button
                key={target}
                type="button"
                onClick={() => void onPromote(item.id, target)}
                disabled={isBusy}
                variant="outline"
                aria-label={`Promote ${TARGET_LABELS[target]}: ${item.title}`}
              >
                <PromoteIcon target={target} />
                {compact ? TARGET_LABELS[target] : `Promote ${TARGET_LABELS[target]}`}
              </Button>
            ))}
          </div>
        )}
        <FeedDetailsButton item={item} disabled={isBusy} onDetails={onDetails} />
      </div>
    </article>
  );
}
