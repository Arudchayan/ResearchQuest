/**
 * The one description of what the Feeds inbox is showing. The list, the status
 * counts, realtime merging, bulk archive and its confirmation all read it, so a
 * new filter is added here and nowhere else.
 */
import type { FeedItem, FeedItemStatus, FeedItemType } from "../types/database";
import { todayKey } from "../utils/time";

export const FEED_ITEM_TYPES = ["paper", "job", "news", "custom"] as const;
export const FEED_ITEM_STATUSES = [
  "new",
  "triaged",
  "promoted",
  "archived",
] as const;

export type FeedTypeFilter = FeedItemType | "all";
export type FeedStatusFilter = FeedItemStatus | "all";
/** "all", leads without a source, or one source id. */
export type FeedSourceFilter = string;
export const FEED_SOURCE_ALL = "all";
export const FEED_SOURCE_UNATTRIBUTED = "unattributed";

/** The inbox leaves snoozed leads out; the other two show only those kinds. */
export type FeedView = "inbox" | "pinned" | "snoozed";

export interface FeedFilters {
  view: FeedView;
  type: FeedTypeFilter;
  status: FeedStatusFilter;
  source: FeedSourceFilter;
  /** Text to find in the title or summary. */
  q: string;
  /** Inclusive local days (yyyy-mm-dd), "" for open-ended. */
  from: string;
  to: string;
}

export const DEFAULT_FEED_FILTERS: FeedFilters = {
  view: "inbox",
  type: "all",
  status: "new",
  source: FEED_SOURCE_ALL,
  q: "",
  from: "",
  to: "",
};

/** Every lead: what "Show all" selects. */
export const UNFILTERED: FeedFilters = { ...DEFAULT_FEED_FILTERS, status: "all" };

const sameFilters = (a: FeedFilters, b: FeedFilters) =>
  (Object.keys(b) as (keyof FeedFilters)[]).every((key) => a[key] === b[key]);

export const isDefaultFeedFilters = (filters: FeedFilters) => sameFilters(filters, DEFAULT_FEED_FILTERS);
export const isUnfiltered = (filters: FeedFilters) => sameFilters(filters, UNFILTERED);

const storageKey = (userId: string) => `rq_feed_filters:${userId}`;

export function loadFeedFilters(userId: string | undefined): FeedFilters {
  const filters = { ...DEFAULT_FEED_FILTERS };
  if (!userId) return filters;
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey(userId)) ?? "{}") as Record<string, unknown>;
    for (const key of Object.keys(filters) as (keyof FeedFilters)[]) {
      const value = saved[key];
      if (typeof value === "string") (filters as Record<string, string>)[key] = value;
    }
    // A value this build does not know would hide everything with no control pressed.
    if (!["inbox", "pinned", "snoozed"].includes(filters.view)) filters.view = DEFAULT_FEED_FILTERS.view;
    if (!["all", ...FEED_ITEM_TYPES].includes(filters.type)) filters.type = DEFAULT_FEED_FILTERS.type;
    if (!["all", ...FEED_ITEM_STATUSES].includes(filters.status)) filters.status = DEFAULT_FEED_FILTERS.status;
  } catch {
    // Storage can be unavailable or hand-edited; the defaults always work.
  }
  return filters;
}

export function saveFeedFilters(userId: string | undefined, filters: FeedFilters): void {
  if (!userId) return;
  try {
    if (isDefaultFeedFilters(filters)) localStorage.removeItem(storageKey(userId));
    else localStorage.setItem(storageKey(userId), JSON.stringify(filters));
  } catch {
    // Not remembering a filter must never block triage.
  }
}

/** The other filters are choices worth keeping; typed text should not outlast a sign-out. */
export function forgetFeedSearch(userId: string): void {
  saveFeedFilters(userId, { ...loadFeedFilters(userId), q: "" });
}

/** Start of a local day as an instant, `offset` days later. */
function dayStart(day: string, offset = 0): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const date = new Date(`${day}T00:00:00`);
  date.setDate(date.getDate() + offset);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export const isInvalidDateRange = ({ from, to }: Pick<FeedFilters, "from" | "to">) =>
  !!from && !!to && from > to;

/**
 * A term as a case-insensitive regular expression that matches it literally.
 * A regex rather than `ilike`, because PostgREST reads `*` in a like pattern as
 * a wildcard and offers no way to escape it.
 */
const literalPattern = (term: string) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function quotePostgrestValue(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

type FilterChain = {
  eq: (column: string, value: string) => FilterChain;
  neq: (column: string, value: string) => FilterChain;
  gt: (column: string, value: string) => FilterChain;
  not: (column: string, operator: "is", value: null) => FilterChain;
  is: (column: string, value: null) => FilterChain;
  or: (filters: string) => FilterChain;
};

export type FeedScope = Partial<FeedFilters> & {
  userId: string;
  /** The database has the pin and snooze columns, so they can be filtered on. */
  triage?: boolean;
};

/** A snooze only holds back a lead that is still waiting for a decision. */
export const isSnoozed = (item: Pick<FeedItem, "snoozed_until" | "status">) =>
  !!item.snoozed_until && item.snoozed_until > todayKey() &&
  item.status !== "archived" && item.status !== "promoted";

export function applyFeedItemListFilters<Q>(query: Q, params: FeedScope): Q {
  let next = (query as unknown as FilterChain).eq("user_id", params.userId);
  if (params.triage) {
    if (params.view === "pinned") {
      next = next.not("pinned_at", "is", null);
    } else if (params.view === "snoozed") {
      next = next.gt("snoozed_until", todayKey()).neq("status", "archived").neq("status", "promoted");
    } else {
      next = next.or(
        `snoozed_until.is.null,snoozed_until.lte.${todayKey()},status.eq.archived,status.eq.promoted`,
      );
    }
  }
  if (params.type && params.type !== "all") next = next.eq("type", params.type);
  if (params.status && params.status !== "all") next = next.eq("status", params.status);
  if (params.source === FEED_SOURCE_UNATTRIBUTED) {
    next = next.is("source_id", null);
  } else if (params.source && params.source !== FEED_SOURCE_ALL) {
    next = next.eq("source_id", params.source);
  }
  const term = params.q?.trim();
  if (term) {
    const pattern = quotePostgrestValue(literalPattern(term));
    next = next.or(`title.imatch.${pattern},summary.imatch.${pattern}`);
  }
  const start = dayStart(params.from ?? "");
  const end = dayStart(params.to ?? "", 1);
  if (start || end) {
    const bounds = (column: string) =>
      [
        start && `${column}.gte.${quotePostgrestValue(start)}`,
        end && `${column}.lt.${quotePostgrestValue(end)}`,
      ].filter(Boolean).join(",");
    // A lead is dated by publication, or by when it arrived if it has none.
    next = next.or(
      `and(${bounds("published_at")}),and(published_at.is.null,${bounds("created_at")})`,
    );
  }
  return next as unknown as Q;
}

function matchesSource(item: FeedItem, source: FeedSourceFilter) {
  if (source === FEED_SOURCE_ALL) return true;
  return source === FEED_SOURCE_UNATTRIBUTED ? !item.source_id : item.source_id === source;
}

function matchesTerm(item: FeedItem, q: string) {
  if (!q.trim()) return true;
  const pattern = new RegExp(literalPattern(q.trim()), "i");
  return pattern.test(item.title) || pattern.test(item.summary ?? "");
}

function matchesView(item: FeedItem, view: FeedView) {
  if (view === "pinned") return !!item.pinned_at;
  return view === "snoozed" ? isSnoozed(item) : !isSnoozed(item);
}

function matchesDates(item: FeedItem, from: string, to: string) {
  const dated = Date.parse(item.published_at ?? item.created_at);
  const start = dayStart(from);
  const end = dayStart(to, 1);
  return (!start || dated >= Date.parse(start)) && (!end || dated < Date.parse(end));
}

/** The same predicate as `applyFeedItemListFilters`, for rows already here. */
export function feedItemMatchesFilters(item: FeedItem, filters: Partial<FeedFilters>): boolean {
  const { view = "inbox", type = "all", status = "all", source = FEED_SOURCE_ALL, q = "", from = "", to = "" } = filters;
  return matchesView(item, view) &&
    (type === "all" || item.type === type) &&
    (status === "all" || item.status === status) &&
    matchesSource(item, source) &&
    matchesTerm(item, q) &&
    matchesDates(item, from, to);
}

/** Words for every filter a write will apply, for the confirmation. */
export function describeFeedFilters({ view, type = "all", status = "all", source, q = "", from = "", to = "" }: Partial<FeedFilters>) {
  const sourceText = !source || source === FEED_SOURCE_ALL
    ? "any source"
    : source === FEED_SOURCE_UNATTRIBUTED
      ? "no source"
      : "the selected source";
  const dates = from && to
    ? `dated ${from} to ${to}`
    : from
      ? `dated ${from} or later`
      : to
        ? `dated ${to} or earlier`
        : "of any date";
  return [
    ...(view === "pinned" ? ["pinned only"] : view === "snoozed" ? ["snoozed only"] : []),
    type === "all" ? "any type" : `type ${type}`,
    status === "all" ? "any status except archived or promoted" : `status ${status}`,
    sourceText,
    dates,
    ...(q.trim() ? [`title or summary containing “${q.trim()}”`] : []),
  ].join(", ");
}
