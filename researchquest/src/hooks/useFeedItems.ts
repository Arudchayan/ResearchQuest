import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { supabase } from "../lib/supabase";
import type {
  FeedItem,
  FeedItemStatus,
  FeedItemType,
  FeedPromoteTarget,
} from "../types/database";
import { logger } from "../utils/logger";
import {
  cacheKeyForList,
  readListCache,
  writeListCache,
} from "../lib/idbCache";
import { normalizeDoi } from "../utils/paperUtils";

export const FEED_ITEM_TYPES = ["paper", "job", "news", "custom"] as const;
export const FEED_ITEM_STATUSES = [
  "new",
  "triaged",
  "archived",
  "promoted",
] as const;

/** Server page cap: the feed list is windowed, never unbounded. */
export const FEED_ITEMS_PAGE_SIZE = 100;

export type FeedTypeFilter = FeedItemType | "all";
export type FeedStatusFilter = FeedItemStatus | "all";
/** "all", leads without a source, or one source id. */
export type FeedSourceFilter = string;
export const FEED_SOURCE_ALL = "all";
export const FEED_SOURCE_UNATTRIBUTED = "unattributed";

export interface FeedListCursor {
  published_at: string | null;
  created_at: string;
  id: string;
}

interface PromoteResponse {
  target: FeedPromoteTarget;
  entity: unknown;
  item: FeedItem;
}

interface RealtimePayload {
  eventType: string;
  new: FeedItem | null;
  old: {
    id?: unknown;
    type?: unknown;
    status?: unknown;
    user_id?: unknown;
    source_id?: unknown;
  } | null;
}

export interface RealtimeMergeOptions {
  type: FeedTypeFilter;
  status: FeedStatusFilter;
  source?: FeedSourceFilter;
  userId?: string;
  hasMore?: boolean;
  windowTail?: FeedListCursor | null;
}

export interface RealtimeMergeResult {
  items: FeedItem[];
  countDelta: number;
  refetch: boolean;
  refetchCount: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function quotePostgrestValue(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

export function feedItemMatchesSource(
  item: FeedItem,
  source: FeedSourceFilter = FEED_SOURCE_ALL,
) {
  if (source === FEED_SOURCE_ALL) return true;
  if (source === FEED_SOURCE_UNATTRIBUTED) return !item.source_id;
  return item.source_id === source;
}

export function feedItemMatchesFilters(
  item: FeedItem,
  type: FeedTypeFilter,
  status: FeedStatusFilter,
  source: FeedSourceFilter = FEED_SOURCE_ALL,
) {
  return (type === "all" || item.type === type) &&
    (status === "all" || item.status === status) &&
    feedItemMatchesSource(item, source);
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

function oldPayloadHasFilterColumns(
  old: RealtimePayload["old"],
  needsSource: boolean,
): old is RealtimePayload["old"] & { type: FeedItemType; status: FeedItemStatus } {
  return !!old &&
    typeof old.type === "string" &&
    typeof old.status === "string" &&
    (!needsSource || old.source_id === null || typeof old.source_id === "string");
}

function oldItemFromPayload(
  old: RealtimePayload["old"] & { type: FeedItemType; status: FeedItemStatus },
): FeedItem {
  return {
    id: typeof old.id === "string" ? old.id : "",
    user_id: typeof old.user_id === "string" ? old.user_id : "",
    type: old.type,
    status: old.status,
    source_id: typeof old.source_id === "string" ? old.source_id : null,
    title: "",
    payload: {},
    created_at: "",
    updated_at: "",
  };
}

type EqChain = {
  eq: (column: string, value: string) => EqChain;
  is: (column: string, value: null) => EqChain;
};

export function applyFeedItemListFilters<Q extends EqChain>(
  query: Q,
  params: {
    userId: string;
    type: FeedTypeFilter;
    status: FeedStatusFilter;
    source?: FeedSourceFilter;
  },
): Q {
  let next: EqChain = query.eq("user_id", params.userId);
  if (params.type !== "all") next = next.eq("type", params.type);
  if (params.status !== "all") next = next.eq("status", params.status);
  if (params.source === FEED_SOURCE_UNATTRIBUTED) {
    next = next.is("source_id", null);
  } else if (params.source && params.source !== FEED_SOURCE_ALL) {
    next = next.eq("source_id", params.source);
  }
  return next as Q;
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

export function applyFeedItemOlderThanFilter<Q extends OrChain>(
  query: Q,
  olderThanDays: number | null | undefined,
  now: Date = new Date(),
): Q {
  if (
    olderThanDays == null ||
    !Number.isFinite(olderThanDays) ||
    olderThanDays <= 0
  ) {
    return query;
  }
  const cutoff = new Date(
    now.getTime() - olderThanDays * 24 * 60 * 60 * 1000,
  ).toISOString();
  const quoted = quotePostgrestValue(cutoff);
  return query.or(
    `published_at.lt.${quoted},and(published_at.is.null,created_at.lt.${quoted})`,
  ) as Q;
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
    if (typeof oldId !== "string") {
      return { items: current, countDelta: 0, refetch: true, refetchCount: false };
    }
    const existed = current.some((item) => item.id === oldId);
    return {
      items: current.filter((item) => item.id !== oldId),
      countDelta: existed ? -1 : 0,
      refetch: false,
      refetchCount: !existed,
    };
  }

  const row = payload.new;
  if (!row || typeof row.id !== "string") {
    return { items: current, countDelta: 0, refetch: true, refetchCount: false };
  }
  if (options.userId && row.user_id !== options.userId) {
    return { items: current, countDelta: 0, refetch: true, refetchCount: false };
  }

  const source = options.source ?? FEED_SOURCE_ALL;
  const newMatches = feedItemMatchesFilters(row, options.type, options.status, source);
  const existingIndex = current.findIndex((item) => item.id === row.id);
  const mergeIntoList = newMatches && (
    existingIndex !== -1 || shouldMergeIntoLoadedWindow(row, options)
  );

  const nextItems = (): FeedItem[] => {
    if (!newMatches) {
      return existingIndex === -1
        ? current
        : current.filter((item) => item.id !== row.id);
    }
    if (!mergeIntoList) return current;
    const merged = existingIndex === -1
      ? [row, ...current]
      : current.map((item) => (item.id === row.id ? row : item));
    return sortFeedItems(merged);
  };

  if (payload.eventType === "INSERT") {
    if (!newMatches) {
      return { items: current, countDelta: 0, refetch: false, refetchCount: false };
    }
    if (existingIndex !== -1) {
      return {
        items: nextItems(),
        countDelta: 0,
        refetch: false,
        refetchCount: false,
      };
    }
    return {
      items: nextItems(),
      countDelta: 1,
      refetch: false,
      refetchCount: false,
    };
  }

  if (!oldPayloadHasFilterColumns(payload.old, source !== FEED_SOURCE_ALL)) {
    return {
      items: nextItems(),
      countDelta: 0,
      refetch: false,
      refetchCount: true,
    };
  }

  const oldMatches = feedItemMatchesFilters(
    oldItemFromPayload(payload.old),
    options.type,
    options.status,
    source,
  );
  const countDelta = (newMatches ? 1 : 0) - (oldMatches ? 1 : 0);
  return {
    items: nextItems(),
    countDelta,
    refetch: false,
    refetchCount: false,
  };
}

const ARXIV_ID_RE = /^(?:\d{4}\.\d{4,5}|[a-z-]+\/\d{7})(?:v\d+)?$/i;
const ARXIV_HOSTS = new Set(["arxiv.org", "www.arxiv.org", "export.arxiv.org"]);

function arxivIdFromUrl(value: string): string | null {
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol) || !ARXIV_HOSTS.has(url.hostname)) return null;
    const [, kind, path] = /^\/(abs|pdf)\/(.+?)\/?$/i.exec(url.pathname) ?? [];
    if (!path) return null;
    const id = kind.toLowerCase() === "pdf" ? path.replace(/\.pdf$/i, "") : path;
    return ARXIV_ID_RE.test(id) ? id : null;
  } catch {
    return null;
  }
}

function explicitArxivId(value: unknown, allowBare = false): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  const prefix = /^arxiv:\s*/i.exec(text);
  const id = prefix ? text.slice(prefix[0].length) : allowBare ? text : "";
  return ARXIV_ID_RE.test(id) ? id : arxivIdFromUrl(text);
}

export function arxivIdFromFeedItem(item: FeedItem): string | null {
  const payload = isRecord(item.payload) ? item.payload : {};
  // Bare IDs only carry arXiv meaning in a dedicated field. Generic feed IDs
  // and publisher URLs can contain identical-looking version or article numbers.
  return explicitArxivId(payload.arxiv_id, true) ??
    explicitArxivId(payload.arxivId, true) ??
    explicitArxivId(payload.id) ??
    explicitArxivId(item.external_id) ??
    (item.url ? arxivIdFromUrl(item.url.trim()) : null);
}

function authorsFromPayload(payload: Record<string, unknown>): string[] {
  const authors = payload.authors ?? payload.author;
  if (Array.isArray(authors)) {
    return authors.filter(
      (value): value is string => typeof value === "string" && value.trim().length > 0,
    );
  }
  if (typeof authors === "string" && authors.trim()) {
    return authors
      .split(/,|;/)
      .map((part) => part.trim())
      .filter(Boolean);
  }
  return [];
}

function normalizeArxivId(id: string): string {
  return id.replace(/v\d+$/i, "").toLowerCase();
}

function normalizeIdentityUrl(url: string): string {
  return url.trim().replace(/\/+$/, "").toLowerCase();
}

type PaperIdentity = { doi?: string | null; source_url?: string | null };

function feedPaperSourceUrl(item: FeedItem, arxivId: string | null): string {
  return (typeof item.url === "string" && item.url.trim()) ||
    (arxivId ? `https://arxiv.org/abs/${arxivId}` : "");
}

function feedPaperIdentity(item: FeedItem) {
  const payload = isRecord(item.payload) ? item.payload : {};
  const arxivId = arxivIdFromFeedItem(item);
  return {
    doi: typeof payload.doi === "string" ? normalizeDoi(payload.doi) : "",
    arxiv: arxivId ? normalizeArxivId(arxivId) : null,
    url: normalizeIdentityUrl(feedPaperSourceUrl(item, arxivId)),
  };
}

function paperMatchKind(
  paper: PaperIdentity,
  lead: ReturnType<typeof feedPaperIdentity>,
): "doi" | "fallback" | null {
  const paperDoi = paper.doi ? normalizeDoi(paper.doi) : "";
  if (paperDoi && lead.doi) return paperDoi === lead.doi ? "doi" : null;

  const paperUrl = paper.source_url;
  if (!paperUrl) return null;
  const paperArxiv = lead.arxiv ? arxivIdFromUrl(paperUrl.trim()) : null;
  if (paperArxiv && normalizeArxivId(paperArxiv) === lead.arxiv) return "fallback";
  return lead.url && normalizeIdentityUrl(paperUrl) === lead.url ? "fallback" : null;
}

export function paperMatchesFeedItem(paper: PaperIdentity, item: FeedItem): boolean {
  return paperMatchKind(paper, feedPaperIdentity(item)) !== null;
}

export function buildPromotePaperFields(item: FeedItem): Record<string, unknown> {
  const payload = isRecord(item.payload) ? item.payload : {};
  const sourceUrl = feedPaperSourceUrl(item, arxivIdFromFeedItem(item));
  const abstractFromPayload =
    typeof payload.abstract === "string" ? payload.abstract.trim() : "";
  const abstract = abstractFromPayload || item.summary || undefined;
  const authors = authorsFromPayload(payload);
  const fields: Record<string, unknown> = {
    title: item.title,
    authors,
  };
  if (abstract) fields.abstract = abstract;
  if (sourceUrl) fields.source_url = sourceUrl;
  if (typeof payload.doi === "string" && payload.doi.trim()) {
    fields.doi = payload.doi.trim();
  }
  return fields;
}

export function getApiBaseUrl() {
  const baseUrl = import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/, "");
  if (!baseUrl) {
    throw new Error("Supabase URL is not configured.");
  }
  return `${baseUrl}/functions/v1/api/v1`;
}

function extractApiErrorMessage(body: unknown, fallback: string) {
  if (
    isRecord(body) &&
    isRecord(body.error) &&
    typeof body.error.message === "string"
  ) {
    return body.error.message;
  }
  return fallback;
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

function applyArchiveExclusions<Q extends NeqChain>(query: Q): Q {
  return query.neq("status", "archived").neq("status", "promoted") as Q;
}

function scopedFeedQuery<T>(
  query: T,
  params: FeedScope,
  extras?: {
    cursor?: FeedListCursor | null;
    olderThanDays?: number | null;
    olderThanNow?: Date;
    excludeArchivedAndPromoted?: boolean;
  },
): T {
  let next: EqChain & OrChain & NeqChain = applyFeedItemListFilters(
    query as EqChain,
    params,
  ) as EqChain & OrChain & NeqChain;
  if (extras?.cursor) {
    next = applyFeedItemKeysetCursor(next, extras.cursor) as EqChain &
      OrChain &
      NeqChain;
  }
  if (extras?.olderThanDays != null) {
    next = applyFeedItemOlderThanFilter(
      next,
      extras.olderThanDays,
      extras.olderThanNow ?? new Date(),
    ) as EqChain & OrChain & NeqChain;
  }
  if (extras?.excludeArchivedAndPromoted) {
    next = applyArchiveExclusions(next);
  }
  return next as T;
}

interface FeedScope {
  userId: string;
  type: FeedTypeFilter;
  status: FeedStatusFilter;
  source?: FeedSourceFilter;
}

const emptyInbox = {
  items: [] as FeedItem[],
  totalCount: 0,
  loading: false,
  loadingOlder: false,
  hasMore: false,
  error: null as string | null,
};
type FeedInbox = typeof emptyInbox;
type TriageStatus = Extract<FeedItemStatus, "new" | "triaged" | "archived">;

function mountInbox(scope: FeedScope, publish: (inbox: FeedInbox) => void) {
  const { userId, type, status } = scope;
  const source = scope.source ?? FEED_SOURCE_ALL;
  const scopeSuffix = source === FEED_SOURCE_ALL ? "" : `:${source}`;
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
    // One exact count per burst. Mutation results and their realtime echoes
    // share this path, so the same status change cannot be counted twice.
    countTimer = setTimeout(async () => {
      try {
        const { count, error } = await scopedFeedQuery(
          supabase.from("feed_items").select("*", { count: "exact", head: true }),
          scope,
        );
        if (!active || version !== countVersion) return;
        if (error) throw error;
        if (count !== null) update({ totalCount: count });
      } catch (error) {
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
      if (!cursor && inbox.items.length === 0) {
        const cached = await readListCache<FeedItem>(cacheKey);
        if (!isCurrent()) return;
        if (cached?.data.length && events.length === 0) {
          update({ items: cached.data, totalCount: cached.data.length, loading: false });
        }
      }

      const query = scopedFeedQuery(
        supabase.from("feed_items").select("*", cursor ? undefined : { count: "exact" }),
        scope,
        { cursor },
      );
      const { data, count, error } = await query
        .order("published_at", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(FEED_ITEMS_PAGE_SIZE);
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
      update({ items, totalCount });
      failedCursor = null;
      if (!cursor) void writeListCache(cacheKey, items.slice(0, FEED_ITEMS_PAGE_SIZE));
    } catch (error) {
      if (!isCurrent()) return;
      logger.error("Failed to fetch feed items", error);
      const message = toFeedErrorMessage(error, FEED_LIST_ERROR_MESSAGE);
      update({ error: message });
      if (cursor) toast.error(message);
    } finally {
      if (isCurrent()) {
        pageEvents = null;
        update({ loading: false, loadingOlder: false });
        if (events.length) recount();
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
    if (result.items !== inbox.items) update({ items: result.items });
    if (!pageEvents && (result.countDelta || result.refetchCount)) recount();
  };

  const subscription = supabase
    .channel(`feed_items_inbox_${userId}_${type}_${status}${scopeSuffix.replace(":", "_")}`)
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

type ExistingPaper = {
  id: string;
  doi?: string | null;
  source_url?: string | null;
  title: string;
  authors: string[];
};

const EXISTING_PAPER_PAGE = 500;

/**
 * Search every one of the user's papers, not just the first page the API
 * returns (it caps a single read), so a match past that cap is still linked
 * instead of offered as a new paper. Pages by id so concurrent inserts or
 * deletes cannot skip or repeat rows. With a lead DOI, hold the first
 * fallback until all pages have been checked for an exact DOI.
 */
async function findExistingPaper(current: FeedItem, userId: string): Promise<ExistingPaper | null> {
  const lead = feedPaperIdentity(current);
  let fallback: ExistingPaper | null = null;
  let afterId: string | null = null;
  for (;;) {
    let query = supabase.from("papers")
      .select("id, doi, source_url, title, authors")
      .eq("user_id", userId);
    if (afterId !== null) query = query.gt("id", afterId);
    const { data, error } = await query
      .order("id", { ascending: true })
      .limit(EXISTING_PAPER_PAGE);
    if (error) throw error;
    const page = (data ?? []) as ExistingPaper[];
    for (const paper of page) {
      const match = paperMatchKind(paper, lead);
      if (match === "doi" || (match === "fallback" && !lead.doi)) return paper;
      if (match === "fallback") fallback ??= paper;
    }
    if (page.length === 0) return fallback;
    afterId = page[page.length - 1].id;
  }
}

async function linkExistingPaper(
  current: FeedItem,
  userId: string,
  existing: ExistingPaper,
): Promise<PromoteResponse> {
  const payload = {
    ...current.payload,
    promotion: { target: "paper", entity_id: existing.id, promoted_at: new Date().toISOString() },
  };
  const { data: item, error: linkError } = await supabase.from("feed_items")
    .update({ status: "promoted", payload })
    .eq("id", current.id)
    .eq("user_id", userId)
    .select("*")
    .single();
  if (linkError || !item) throw linkError ?? new Error("Failed to promote feed item");
  return { target: "paper", entity: existing, item };
}

export function useFeedItems(
  userId: string | undefined,
  filters: { type: FeedTypeFilter; status: FeedStatusFilter; source?: FeedSourceFilter },
) {
  const { type, status, source = FEED_SOURCE_ALL } = filters;
  const scopeKey = userId ? `${userId}:${type}:${status}:${source}` : "";
  const [state, setState] = useState({ scopeKey: "", inbox: emptyInbox });
  const inbox = state.scopeKey === scopeKey ? state.inbox : { ...emptyInbox, loading: !!userId };
  const activeInbox = useRef<ReturnType<typeof mountInbox> | null>(null);
  const itemActions = useRef(new Set<string>());
  const [busyItemIds, setBusyItemIds] = useState<ReadonlySet<string>>(new Set());
  const archiveRunning = useRef(false);
  const [archiving, setArchiving] = useState(false);

  useEffect(() => {
    if (!userId) return;
    const mounted = mountInbox({ userId, type, status, source }, (inbox) => setState({ scopeKey, inbox }));
    activeInbox.current = mounted;
    return () => {
      activeInbox.current = null;
      mounted.dispose();
    };
  }, [scopeKey, source, status, type, userId]);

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

  const updateStatus = async (itemId: string, nextStatus: TriageStatus) => {
    if (!userId) return false;
    return (await runItemAction(itemId, async () => {
      try {
        const { data, error } = await supabase.from("feed_items")
          .update({ status: nextStatus })
          .eq("id", itemId)
          .eq("user_id", userId)
          .select("*")
          .single();
        if (error || !data) throw error ?? new Error(FEED_MUTATION_ERROR_MESSAGE);
        forUser()?.applyRow(data);
        if (nextStatus === "archived") toast.success("Feed item archived");
        return true;
      } catch (error) {
        reportError(error, FEED_MUTATION_ERROR_MESSAGE);
        return false;
      }
    })) ?? false;
  };

  const archiveMatchingFeedItems = async (olderThanDays?: number | null) => {
    if (!userId || archiveRunning.current) return false;
    const scope = { userId, type, status, source };
    const cutoffDays = olderThanDays && Number.isFinite(olderThanDays) && olderThanDays > 0
      ? olderThanDays
      : null;
    const filters = {
      olderThanDays: cutoffDays,
      olderThanNow: new Date(),
      excludeArchivedAndPromoted: true,
    };
    archiveRunning.current = true;
    setArchiving(true);
    try {
      const { count, error } = await scopedFeedQuery(
        supabase.from("feed_items").select("*", { count: "exact", head: true }),
        scope,
        filters,
      );
      if (error) throw error;
      if (!count) {
        toast.info("No matching feed items to archive.");
        return true;
      }
      const daysLabel = cutoffDays ? ` older than ${cutoffDays} day${cutoffDays === 1 ? "" : "s"}` : "";
      if (!window.confirm(`Archive ${count} matching feed item${count === 1 ? "" : "s"}${daysLabel}?`)) return false;

      const { data, error: updateError } = await scopedFeedQuery(
        supabase.from("feed_items").update({ status: "archived" }),
        scope,
        filters,
      ).select("id");
      if (updateError) throw updateError;
      const archived = data?.length ?? count;
      toast.success(`${archived} feed item${archived === 1 ? "" : "s"} archived`);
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

  const promoteFeedItem = async (itemId: string, target: FeedPromoteTarget) => {
    if (!userId) return null;
    return runItemAction(itemId, async () => {
      const current = forUser()?.find(itemId);
      if (!current) {
        toast.error("Feed item not found. Refresh and try again.");
        return null;
      }
      if (current.status === "promoted") {
        toast.info("Already promoted — no duplicate created.");
        return null;
      }
      if (current.status === "archived") {
        toast.error("Archived items can't be promoted. Mark it new first.");
        return null;
      }
      try {
        const existingPaper = target === "paper" ? await findExistingPaper(current, userId) : null;
        const confirmation = existingPaper
          ? `Link "${current.title}" to the existing paper "${existingPaper.title}"?`
          : `Promote "${current.title}" to ${target}? This creates a new ${target}.`;
        if (!window.confirm(confirmation)) return null;

        const linked = existingPaper ? await linkExistingPaper(current, userId, existingPaper) : null;
        let promoted = linked;
        if (!promoted) {
          const { data: { session } } = await supabase.auth.getSession();
          if (!session?.access_token) {
            toast.error("Your session expired. Please sign in again.");
            return null;
          }
          const response = await fetch(
            `${getApiBaseUrl()}/feed-items/${encodeURIComponent(itemId)}/promote`,
            {
              method: "POST",
              headers: {
                Authorization: `Bearer ${session.access_token}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                target,
                ...(target === "paper" ? buildPromotePaperFields(current) : {}),
              }),
            },
          );
          if (response.status === 409) {
            toast.info("Already promoted — no duplicate created.");
            forUser()?.applyRow({ ...current, status: "promoted" });
            return null;
          }
          const body = await response.json();
          if (!response.ok) throw new Error(extractApiErrorMessage(body, "Failed to promote feed item"));
          promoted = body as PromoteResponse;
        }

        forUser()?.applyRow(promoted.item);
        toast.success(`Promoted to ${target}`, {
          description: linked
            ? "Linked an existing paper. Undo reverts the feed status; the paper is kept."
            : "Undo reverts the feed status; the new copy is kept.",
          action: {
            label: "Undo",
            onClick: () => { void updateStatus(itemId, current.status === "triaged" ? "triaged" : "new"); },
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
    archiving,
    isItemBusy: (itemId: string) => busyItemIds.has(`${userId}:${itemId}`),
    refreshFeedItems: () => forUser()?.refresh(),
    retryFeedItems: () => forUser()?.retry(),
    loadOlderFeedItems: () => forUser()?.loadOlder(),
    archiveFeedItem: (itemId: string) => updateStatus(itemId, "archived"),
    markFeedItemTriaged: (itemId: string) => updateStatus(itemId, "triaged"),
    promoteFeedItem,
    archiveMatchingFeedItems,
  };
}
