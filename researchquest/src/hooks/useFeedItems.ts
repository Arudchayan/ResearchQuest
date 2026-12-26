import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { supabase } from "../lib/supabase";
import type {
  FeedItem,
  FeedItemStatus,
  FeedPromoteTarget,
} from "../types/database";
import {
  applyFeedItemListFilters,
  DEFAULT_FEED_FILTERS,
  describeFeedFilters,
  FEED_ITEM_STATUSES,
  FEED_SOURCE_ALL,
  feedItemMatchesFilters,
  isInvalidDateRange,
  quotePostgrestValue,
  type FeedFilters,
  type FeedScope,
} from "../lib/feedFilters";
import { useLocalDayKey } from "./useLocalDayKey";
import { todayKey } from "../utils/time";
import { logger } from "../utils/logger";
import {
  cacheKeyForList,
  readListCache,
  writeListCache,
} from "../lib/idbCache";
import {
  findExistingPaperDestination,
  findPreviousDestination,
  promotionBlock,
  promoteLead,
  type PromoteOptions,
  type ReusableDestination,
} from "../lib/feedPromotions";

export {
  arxivIdFromFeedItem,
  buildPromotePaperFields,
  getApiBaseUrl,
  paperMatchesFeedItem,
} from "../lib/feedPromotions";
export type { PromoteOptions } from "../lib/feedPromotions";

export interface FeedPromotionPreview {
  item: FeedItem;
  target: FeedPromoteTarget;
  reusable: ReusableDestination | null;
}

/** Server page cap: the feed list is windowed, never unbounded. */
export const FEED_ITEMS_PAGE_SIZE = 100;

export interface FeedListCursor {
  published_at: string | null;
  created_at: string;
  id: string;
}

interface RealtimePayload {
  eventType: string;
  new: FeedItem | null;
  old: { id?: unknown } | null;
}

export type RealtimeMergeOptions = Partial<FeedFilters> & {
  userId?: string;
  hasMore?: boolean;
  windowTail?: FeedListCursor | null;
};

export interface RealtimeMergeResult {
  items: FeedItem[];
  refetch: boolean;
}

export function compareFeedItems(a: FeedItem, b: FeedItem) {
  const aPublished = a.published_at;
  const bPublished = b.published_at;
  if (aPublished && bPublished && aPublished !== bPublished) {
    return bPublished.localeCompare(aPublished);
  }
  if (aPublished && !bPublished) return -1;
  if (!aPublished && bPublished) return 1;
  if (a.created_at !== b.created_at) {
    return b.created_at.localeCompare(a.created_at);
  }
  return b.id.localeCompare(a.id);
}

function sortFeedItems(items: FeedItem[]) {
  return [...items].sort(compareFeedItems);
}

export function feedItemAtOrAboveCursor(
  item: FeedItem,
  cursor: FeedListCursor,
): boolean {
  const pivot: FeedItem = {
    ...item,
    id: cursor.id,
    created_at: cursor.created_at,
    published_at: cursor.published_at,
  };
  return compareFeedItems(item, pivot) <= 0;
}

function shouldMergeIntoLoadedWindow(
  row: FeedItem,
  options: Pick<RealtimeMergeOptions, "hasMore" | "windowTail">,
): boolean {
  if (!options.hasMore) return true;
  if (!options.windowTail) return true;
  return feedItemAtOrAboveCursor(row, options.windowTail);
}

export function feedItemsKeysetOrFilter(cursor: FeedListCursor): string {
  const created = quotePostgrestValue(cursor.created_at);
  const id = quotePostgrestValue(cursor.id);
  if (cursor.published_at == null) {
    return [
      `and(published_at.is.null,created_at.lt.${created})`,
      `and(published_at.is.null,created_at.eq.${created},id.lt.${id})`,
    ].join(",");
  }
  const published = quotePostgrestValue(cursor.published_at);
  return [
    `published_at.lt.${published}`,
    `and(published_at.eq.${published},created_at.lt.${created})`,
    `and(published_at.eq.${published},created_at.eq.${created},id.lt.${id})`,
    "published_at.is.null",
  ].join(",");
}

type OrChain = { or: (filters: string) => OrChain };

export function applyFeedItemKeysetCursor<Q extends OrChain>(
  query: Q,
  cursor: FeedListCursor | null,
): Q {
  if (!cursor) return query;
  return query.or(feedItemsKeysetOrFilter(cursor)) as Q;
}

export function feedItemCursorFromRow(item: FeedItem): FeedListCursor {
  return {
    published_at: item.published_at ?? null,
    created_at: item.created_at,
    id: item.id,
  };
}

export function mergeRealtimeFeedItem(
  current: FeedItem[],
  payload: RealtimePayload,
  options: RealtimeMergeOptions,
): RealtimeMergeResult {
  if (payload.eventType === "DELETE") {
    const oldId = payload.old?.id;
    if (typeof oldId !== "string") return { items: current, refetch: true };
    return { items: current.filter((item) => item.id !== oldId), refetch: false };
  }

  const row = payload.new;
  if (!row || typeof row.id !== "string" || (options.userId && row.user_id !== options.userId)) {
    return { items: current, refetch: true };
  }

  const existing = current.some((item) => item.id === row.id);
  // Realtime leaves out large values that an update did not change, such as a long summary.
  if (current[0] && Object.keys(current[0]).some((column) => !(column in row))) {
    return { items: current, refetch: true };
  }
  if (!feedItemMatchesFilters(row, options)) {
    return { items: existing ? current.filter((item) => item.id !== row.id) : current, refetch: false };
  }
  if (!existing && !shouldMergeIntoLoadedWindow(row, options)) {
    return { items: current, refetch: false };
  }
  const merged = existing
    ? current.map((item) => (item.id === row.id ? row : item))
    : [row, ...current];
  return { items: sortFeedItems(merged), refetch: false };
}

export const FEED_LIST_ERROR_MESSAGE = "Couldn't load feeds. Retry?";
export const FEED_MUTATION_ERROR_MESSAGE = "Feed update failed. Retry?";

function toFeedErrorMessage(error: unknown, fallback: string) {
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message;
  }
  return fallback;
}

type NeqChain = { neq: (column: string, value: string) => NeqChain };

const ARCHIVE_PREVIEW_SAMPLE_SIZE = 3;

/** The confirmation names every filter the write will apply, the count, and a few example titles. */
function describeArchiveScope(
  count: number,
  sample: { title?: string | null }[],
  scope: FeedScope,
  held: string[],
) {
  const examples = sample.map((row) => `• ${row.title?.trim() || "Untitled lead"}`);
  const rest = count - examples.length;
  return [
    `Archive ${count} matching feed item${count === 1 ? "" : "s"}?`,
    `Scope: ${describeFeedFilters(scope)}.`,
    ...(held.length ? [`This includes ${held.join(" and ")}.`] : []),
    ...(examples.length ? ["Examples:", ...examples] : []),
    ...(rest > 0 ? [`…and ${rest} more.`] : []),
  ].join("\n");
}

/** The inbox scope, minus leads that bulk archive never touches. */
function archiveQuery<T>(query: T, scope: FeedScope): T {
  return (applyFeedItemListFilters(query, scope) as NeqChain)
    .neq("status", "archived")
    .neq("status", "promoted") as T;
}

/** The leads in the write that the owner set aside on purpose, in words. */
async function describeHeldLeads(scope: FeedScope) {
  if (!scope.triage) return [];
  const count = () => archiveQuery(supabase.from("feed_items").select("*", { count: "exact", head: true }), scope);
  const kinds = [["pinned", () => count().not("pinned_at", "is", null)] as const];
  // The inbox view has already left snoozed leads out.
  const held = scope.view && scope.view !== "inbox"
    ? [...kinds, ["snoozed", () => count().gt("snoozed_until", todayKey())] as const]
    : kinds;
  const found = await Promise.all(held.map(async ([kind, run]) => {
    const { count: n, error } = await run();
    if (error) throw error;
    return n ? `${n} ${kind} lead${n === 1 ? "" : "s"}` : "";
  }));
  return found.filter(Boolean);
}

/** Preview, confirm, then write: one predicate for the list, the preview and the write. */
async function archiveScope(scope: FeedScope): Promise<"archived" | "empty" | "cancelled"> {
  const { data: sample, count, error } = await archiveQuery(
    supabase.from("feed_items").select("title", { count: "exact" }),
    scope,
  )
    .order("created_at", { ascending: false })
    .limit(ARCHIVE_PREVIEW_SAMPLE_SIZE);
  if (error) throw error;
  if (!count) {
    toast.info("No matching feed items to archive.");
    return "empty";
  }
  const preview = describeArchiveScope(
    count,
    (sample ?? []) as { title?: string | null }[],
    scope,
    await describeHeldLeads(scope),
  );
  if (!window.confirm(preview)) return "cancelled";

  const { data, error: updateError } = await archiveQuery(
    supabase.from("feed_items").update({ status: "archived" }),
    scope,
  ).select("id");
  if (updateError) throw updateError;
  const archived = data?.length ?? count;
  toast.success(`${archived} feed item${archived === 1 ? "" : "s"} archived`);
  return "archived";
}

export type FeedStatusCounts = Record<FeedItemStatus, number>;

/** One exact head count per status, under every other filter. */
async function countByStatus(scope: FeedScope): Promise<FeedStatusCounts> {
  const entries = await Promise.all(
    FEED_ITEM_STATUSES.map(async (status) => {
      const { count, error } = await applyFeedItemListFilters(
        supabase.from("feed_items").select("*", { count: "exact", head: true }),
        { ...scope, status },
      );
      if (error || count === null) throw error ?? new Error("No count");
      return [status, count] as const;
    }),
  );
  return Object.fromEntries(entries) as FeedStatusCounts;
}

const emptyInbox = {
  items: [] as FeedItem[],
  totalCount: 0,
  loading: false,
  /** The database has the columns for notes, reasons, pins and snooze. */
  triage: false,
  /** True once the server has answered; a cached copy alone is not it. */
  loaded: false,
  loadingOlder: false,
  hasMore: false,
  error: null as string | null,
};
type FeedInbox = typeof emptyInbox;
type TriageStatus = Extract<FeedItemStatus, "new" | "triaged" | "archived">;
export type FeedTriagePatch = Partial<
  Pick<FeedItem, "triage_note" | "dismiss_reason" | "pinned_at" | "snoozed_until">
> & { status?: TriageStatus };

/** The archive receipt, with an Undo back to where the lead was. */
function announceArchived(
  from: FeedItemStatus | undefined,
  reason: FeedItem["dismiss_reason"],
  write: (patch: FeedTriagePatch, options: { receipt: string; onlyFrom: FeedItemStatus }) => unknown,
) {
  const previous = from === "triaged" ? "triaged" : "new";
  toast.success("Feed item archived", {
    action: {
      label: "Undo",
      onClick: () => {
        void write({ status: previous, ...(reason ? { dismiss_reason: null } : {}) }, {
          onlyFrom: "archived",
          receipt: `Feed item restored to ${previous === "new" ? "New" : "Triaged"}`,
        });
      },
    },
  });
}

/** Hosted databases gain the triage columns later than the app does: read without them. */
async function readFeedPage<T extends { error: { code?: string } | null }>(
  scope: FeedScope,
  page: () => PromiseLike<T>,
) {
  const result = await page();
  if (result.error?.code !== "42703") return result;
  scope.triage = false;
  return page();
}

let channelSequence = 0;

function mountInbox(
  scope: FeedScope & FeedFilters,
  publish: (inbox: FeedInbox) => void,
  publishCounts: (counts: FeedStatusCounts) => void,
) {
  const { userId, view, type, status, source } = scope;
  // Assumed until the database says it has no such columns.
  scope.triage = true;
  const narrowed = !!(scope.q.trim() || scope.from || scope.to);
  const scopeSuffix = `${source === FEED_SOURCE_ALL ? "" : `:${source}`}${view === "inbox" ? "" : `:${view}`}`;
  const cacheKey = cacheKeyForList("feed_items", `${userId}:${type}:${status}${scopeSuffix}`);
  let inbox = emptyInbox;
  let active = true;
  let serverCursor: FeedListCursor | null = null;
  let failedCursor: FeedListCursor | null = null;
  let pageEvents: RealtimePayload[] | null = null;
  let countTimer: ReturnType<typeof setTimeout> | undefined;
  let countVersion = 0;

  const update = (patch: Partial<FeedInbox>) => {
    if (!active) return;
    inbox = { ...inbox, ...patch };
    inbox.totalCount = Math.max(inbox.items.length, inbox.totalCount);
    inbox.hasMore = serverCursor !== null && inbox.items.length < inbox.totalCount;
    publish(inbox);
  };

  const recount = () => {
    if (countTimer) clearTimeout(countTimer);
    const version = ++countVersion;
    // One set of exact counts per burst. Mutation results and their realtime
    // echoes share this path, so the same change cannot be counted twice.
    countTimer = setTimeout(async () => {
      try {
        const counts = await countByStatus(scope);
        if (!active || version !== countVersion) return;
        publishCounts(counts);
        update({
          totalCount: status === "all"
            ? Object.values(counts).reduce((sum, count) => sum + count, 0)
            : counts[status],
        });
      } catch (error) {
        // The last good counts stay on screen.
        logger.error("Failed to count feed items", error);
      }
    }, 75);
  };

  const merge = (items: FeedItem[], payload: RealtimePayload, totalCount: number) =>
    mergeRealtimeFeedItem(items, payload, {
      ...scope,
      windowTail: serverCursor,
      hasMore: items.length < totalCount,
    });

  const load = async (cursor: FeedListCursor | null = null) => {
    if (!active) return;
    const events: RealtimePayload[] = [];
    pageEvents = events;
    if (!cursor) {
      if (countTimer) clearTimeout(countTimer);
      ++countVersion;
      serverCursor = null;
    }
    const isCurrent = () => active && pageEvents === events;
    update({ loading: !cursor, loadingOlder: !!cursor, error: null });
    failedCursor = cursor;
    try {
      // The offline copy holds unsearched, undated lists only.
      if (!cursor && !narrowed && inbox.items.length === 0) {
        const cached = await readListCache<FeedItem>(cacheKey);
        if (!isCurrent()) return;
        // A lead may have been snoozed since the copy was written.
        const offline = cached?.data.filter((item) => feedItemMatchesFilters(item, scope)) ?? [];
        if (offline.length && events.length === 0) {
          update({ items: offline, totalCount: offline.length, loading: false });
        }
      }

      const page = () => applyFeedItemKeysetCursor(
        applyFeedItemListFilters(
          supabase.from("feed_items").select("*", cursor ? undefined : { count: "exact" }),
          scope,
        ),
        cursor,
      )
        .order("published_at", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(FEED_ITEMS_PAGE_SIZE);
      const { data, count, error } = await readFeedPage(scope, page);
      if (!isCurrent()) return;
      if (error) throw error;

      const rows = (data ?? []) as FeedItem[];
      const last = rows[rows.length - 1];
      if (last || !cursor) serverCursor = last ? feedItemCursorFromRow(last) : null;
      const totalCount = cursor ? inbox.totalCount : count ?? rows.length;
      const previous = cursor ? inbox.items : [];
      const byId = new Map(rows.map((row) => [row.id, row]));
      for (const row of previous) byId.set(row.id, row);
      let items = sortFeedItems([...byId.values()]);
      // A page response can predate an event delivered while it was loading.
      for (const event of events) items = merge(items, event, totalCount).items;
      update({ items, totalCount, loaded: true, triage: scope.triage });
      failedCursor = null;
      if (!cursor && !narrowed) void writeListCache(cacheKey, items.slice(0, FEED_ITEMS_PAGE_SIZE));
    } catch (error) {
      if (!isCurrent()) return;
      logger.error("Failed to fetch feed items", error);
      const message = toFeedErrorMessage(error, FEED_LIST_ERROR_MESSAGE);
      update({ error: message, loaded: true });
      if (cursor) toast.error(message);
    } finally {
      if (isCurrent()) {
        pageEvents = null;
        update({ loading: false, loadingOlder: false });
        if (!cursor || events.length) recount();
      }
    }
  };

  const apply = (event: RealtimePayload) => {
    if (!active) return;
    const result = merge(inbox.items, event, inbox.totalCount);
    if (result.refetch) {
      void load();
      return;
    }
    pageEvents?.push(event);
    if (result.items !== inbox.items) {
      // Keep "more to load" honest until the recount arrives.
      const removed = result.items.length < inbox.items.length ? 1 : 0;
      update({ items: result.items, totalCount: inbox.totalCount - removed });
    }
    if (!pageEvents) recount();
  };

  const subscription = supabase
    // Unique per mount: a reused channel name returns the one still closing.
    .channel(`feed_items_inbox_${userId}_${++channelSequence}`)
    .on("postgres_changes", {
      event: "*",
      schema: "public",
      table: "feed_items",
      filter: `user_id=eq.${userId}`,
    }, (payload) => {
      apply({
        eventType: payload.eventType,
        new: (payload.new ?? null) as FeedItem | null,
        old: payload.old ?? null,
      });
    })
    .subscribe();
  void load();

  return {
    userId,
    triage: () => !!scope.triage,
    find: (id: string) => inbox.items.find((item) => item.id === id),
    applyRow: (row: FeedItem) => apply({ eventType: "UPDATE", new: row, old: null }),
    fail: (error: string) => {
      failedCursor = null;
      update({ error });
    },
    refresh: () => load(),
    retry: () => load(failedCursor),
    loadOlder: () => {
      if (inbox.hasMore && serverCursor && !pageEvents) return load(serverCursor);
    },
    dispose: () => {
      active = false;
      if (countTimer) clearTimeout(countTimer);
      void subscription.unsubscribe();
    },
  };
}

export function useFeedItems(userId: string | undefined, filters: Partial<FeedFilters>) {
  const { view, type, status, source, q, from, to } = { ...DEFAULT_FEED_FILTERS, ...filters };
  // Snoozed leads return by date, so a new local day is a new list.
  const day = useLocalDayKey();
  // Counts ignore the status, so they stay put while switching between buckets.
  const countKey = JSON.stringify([userId, day, view, type, source, q.trim(), from, to]);
  const scopeKey = userId ? `${countKey}:${status}` : "";
  const [counted, setCounted] = useState<{ key: string; counts: FeedStatusCounts } | null>(null);
  const [state, setState] = useState({ scopeKey: "", inbox: emptyInbox });
  const inbox = state.scopeKey === scopeKey ? state.inbox : { ...emptyInbox, loading: !!userId };
  // Kept across scopes, so the controls do not blink away while a new list loads.
  const [triage, setTriage] = useState(false);
  const activeInbox = useRef<ReturnType<typeof mountInbox> | null>(null);
  const itemActions = useRef(new Set<string>());
  const [busyItemIds, setBusyItemIds] = useState<ReadonlySet<string>>(new Set());
  const archiveRunning = useRef(false);
  const [archiving, setArchiving] = useState(false);

  useEffect(() => {
    if (!userId) return;
    const mounted = mountInbox(
      { userId, view, type, status, source, q, from, to },
      (inbox) => {
        setState({ scopeKey, inbox });
        if (inbox.loaded && !inbox.error) setTriage(inbox.triage);
      },
      (counts) => setCounted({ key: countKey, counts }),
    );
    activeInbox.current = mounted;
    return () => {
      activeInbox.current = null;
      mounted.dispose();
    };
  }, [countKey, from, q, scopeKey, source, status, to, type, userId, view]);

  const forUser = () => activeInbox.current?.userId === userId ? activeInbox.current : null;
  const reportError = (error: unknown, fallback: string) => {
    const message = toFeedErrorMessage(error, fallback);
    logger.error(fallback, error);
    forUser()?.fail(message);
    toast.error(message);
  };

  const runItemAction = async <T,>(itemId: string, action: () => Promise<T>) => {
    const key = `${userId}:${itemId}`;
    if (itemActions.current.has(key)) return null;
    itemActions.current.add(key);
    setBusyItemIds(new Set(itemActions.current));
    try {
      return await action();
    } finally {
      itemActions.current.delete(key);
      setBusyItemIds(new Set(itemActions.current));
    }
  };

  const updateLead = async (
    itemId: string,
    patch: FeedTriagePatch,
    { receipt, onlyFrom }: { receipt?: string; onlyFrom?: FeedItemStatus } = {},
  ) => {
    if (!userId) return false;
    return (await runItemAction(itemId, async () => {
      const current = forUser()?.find(itemId);
      // A lead that leaves the archive is no longer dismissed for that reason.
      const changes = patch.status && patch.status !== "archived" && current?.dismiss_reason
        ? { ...patch, dismiss_reason: null }
        : patch;
      try {
        let update = supabase.from("feed_items")
          .update(changes)
          .eq("id", itemId)
          .eq("user_id", userId);
        // An Undo must not overwrite whatever happened to the lead since.
        if (onlyFrom) update = update.eq("status", onlyFrom);
        const { data, error } = await update.select("*").single();
        if (error || !data) throw error ?? new Error(FEED_MUTATION_ERROR_MESSAGE);
        forUser()?.applyRow(data);
        if (patch.status === "archived" && current?.status !== "archived") {
          announceArchived(current?.status, data.dismiss_reason, (patch, options) => updateLead(itemId, patch, options));
        } else if (receipt) {
          toast.success(receipt);
        }
        return true;
      } catch (error) {
        reportError(error, FEED_MUTATION_ERROR_MESSAGE);
        return false;
      }
    })) ?? false;
  };

  const archiveMatchingFeedItems = async () => {
    const scope = { userId: userId ?? "", view, type, status, source, q, from, to, triage: forUser()?.triage() ?? false };
    if (!userId || archiveRunning.current || isInvalidDateRange(scope)) return false;
    archiveRunning.current = true;
    setArchiving(true);
    try {
      const outcome = await archiveScope(scope);
      if (outcome === "cancelled") return false;
      if (outcome === "empty") return true;
      await forUser()?.refresh();
      return true;
    } catch (error) {
      reportError(error, FEED_MUTATION_ERROR_MESSAGE);
      return false;
    } finally {
      archiveRunning.current = false;
      setArchiving(false);
    }
  };

  /** Look up what a promotion could reuse, so the preview can offer it. */
  const previewFeedPromotion = async (itemId: string, target: FeedPromoteTarget) => {
    if (!userId) return null;
    return runItemAction(itemId, async () => {
      const current = forUser()?.find(itemId);
      const block = promotionBlock(current);
      if (block || !current) {
        toast[block?.level ?? "error"](block?.message ?? "Feed item not found.");
        return null;
      }
      try {
        const reusable = (await findPreviousDestination(current, userId, target)) ??
          (target === "paper" ? await findExistingPaperDestination(current, userId) : null);
        return { item: current, target, reusable } satisfies FeedPromotionPreview;
      } catch (error) {
        reportError(error, "Failed to promote feed item");
        return null;
      }
    });
  };

  const promoteFeedItem = async (
    itemId: string,
    target: FeedPromoteTarget,
    options: PromoteOptions = {},
  ) => {
    if (!userId) return null;
    return runItemAction(itemId, async () => {
      const current = forUser()?.find(itemId);
      const block = promotionBlock(current);
      if (block || !current) {
        toast[block?.level ?? "error"](block?.message ?? "Feed item not found.");
        return null;
      }
      try {
        const outcome = await promoteLead(current, userId, target, options);
        if (outcome.kind === "cancelled") return null;
        if (outcome.kind === "signed-out") {
          toast.error("Your session expired. Please sign in again.");
          return null;
        }
        if (outcome.kind === "conflict") {
          toast.info("Already promoted — no duplicate created.");
          forUser()?.applyRow({ ...current, status: "promoted" });
          return null;
        }
        const { promoted, linked } = outcome;
        forUser()?.applyRow(promoted.item);
        toast.success(`Promoted to ${target}`, {
          description: linked
            ? `Linked an existing ${target}. Undo reverts the feed status; the ${target} is kept.`
            : "Undo reverts the feed status; the new copy is kept.",
          action: {
            label: "Undo",
            onClick: () => { void updateLead(itemId, { status: current.status === "triaged" ? "triaged" : "new" }); },
          },
        });
        return promoted;
      } catch (error) {
        reportError(error, "Failed to promote feed item");
        return null;
      }
    });
  };

  return {
    ...inbox,
    triage,
    counts: counted?.key === countKey ? counted.counts : null,
    archiving,
    isItemBusy: (itemId: string) => busyItemIds.has(`${userId}:${itemId}`),
    refreshFeedItems: () => forUser()?.refresh(),
    retryFeedItems: () => forUser()?.retry(),
    loadOlderFeedItems: () => forUser()?.loadOlder(),
    archiveFeedItem: (itemId: string) => updateLead(itemId, { status: "archived" }),
    restoreFeedItem: (itemId: string) => updateLead(itemId, { status: "new" }, { receipt: "Feed item restored to New" }),
    markFeedItemTriaged: (itemId: string) => updateLead(itemId, { status: "triaged" }, { receipt: "Marked as triaged" }),
    updateFeedLead: updateLead,
    promoteFeedItem,
    previewFeedPromotion,
    archiveMatchingFeedItems,
  };
}
