import { isDemoMode, supabase } from "./supabase";
import type { FeedItem, FeedPromoteTarget } from "../types/database";
import { normalizeDoi } from "../utils/paperUtils";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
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

export function extractApiErrorMessage(body: unknown, fallback: string) {
  if (
    isRecord(body) &&
    isRecord(body.error) &&
    typeof body.error.message === "string"
  ) {
    return body.error.message;
  }
  return fallback;
}

export type ExistingPaper = {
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
export async function findExistingPaper(current: FeedItem, userId: string): Promise<ExistingPaper | null> {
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


export interface PromoteResponse {
  target: FeedPromoteTarget;
  entity: unknown;
  item: FeedItem;
}

export const PROMOTE_TABLES = {
  paper: "papers",
  task: "tasks",
  note: "notes",
} as const;

/** The destination a lead was last promoted to, kept in `payload.promotion`. */
export function feedPromotionOf(
  item: Pick<FeedItem, "payload">,
): { target: FeedPromoteTarget; entityId: string } | null {
  const promotion = isRecord(item.payload) ? item.payload.promotion : null;
  if (!isRecord(promotion)) return null;
  const { target, entity_id: entityId } = promotion;
  if (target !== "paper" && target !== "task" && target !== "note") return null;
  return typeof entityId === "string" && entityId ? { target, entityId } : null;
}

export interface ReusableDestination {
  id: string;
  title: string;
  /** How it was found: the lead's own earlier promotion, or a matching paper. */
  reason: "previous" | "match";
}

/** The earlier destination of this lead for `target`, if it still exists. */
export async function findPreviousDestination(
  current: FeedItem,
  userId: string,
  target: FeedPromoteTarget,
): Promise<ReusableDestination | null> {
  const previous = feedPromotionOf(current);
  if (!previous || previous.target !== target) return null;
  const { data, error } = await supabase
    .from(PROMOTE_TABLES[target])
    .select("id, title")
    .eq("id", previous.entityId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  const row = data as { id: string; title?: string | null } | null;
  return row ? { id: row.id, title: row.title ?? "Untitled", reason: "previous" } : null;
}

/** An existing paper that matches the lead's DOI, arXiv id or URL. */
export async function findExistingPaperDestination(
  current: FeedItem,
  userId: string,
): Promise<ReusableDestination | null> {
  const paper = await findExistingPaper(current, userId);
  return paper ? { id: paper.id, title: paper.title, reason: "match" } : null;
}

/** Point the lead at an entity that already exists; nothing new is created. */
export async function linkExistingEntity(
  current: FeedItem,
  userId: string,
  target: FeedPromoteTarget,
  entity: { id: string },
): Promise<PromoteResponse> {
  const payload = {
    ...current.payload,
    promotion: { target, entity_id: entity.id, promoted_at: new Date().toISOString() },
  };
  const { data: item, error: linkError } = await supabase.from("feed_items")
    .update({ status: "promoted", payload })
    .eq("id", current.id)
    .eq("user_id", userId)
    .select("*")
    .single();
  if (linkError || !item) throw linkError ?? new Error("Failed to promote feed item");
  return { target, entity, item };
}

export interface PromoteOptions {
  /** The caller already showed a preview, so skip the confirm() prompt. */
  confirmed?: boolean;
  /** Edits to the proposed record (title, priority, body, …). */
  fields?: Record<string, unknown>;
  /** Link this existing entity instead of creating a new one. */
  reuseEntityId?: string;
}

export type PromoteOutcome =
  | { kind: "promoted"; promoted: PromoteResponse; linked: boolean }
  | { kind: "conflict" }
  | { kind: "signed-out" }
  | { kind: "cancelled" };

function textField(fields: Record<string, unknown>, key: string): string | undefined {
  const value = fields[key];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/** Client-side twin of the API's promotion row, used only by the offline demo. */
function demoPromotionRow(
  target: FeedPromoteTarget,
  item: FeedItem,
  fields: Record<string, unknown>,
  userId: string,
): Record<string, unknown> {
  const title = textField(fields, "title") ?? item.title;
  if (target === "paper") {
    return {
      user_id: userId,
      title,
      authors: Array.isArray(fields.authors) ? fields.authors : [],
      doi: textField(fields, "doi") ?? null,
      source_url: textField(fields, "source_url") ?? null,
      status: "To Read",
      topic_ids: [],
      abstract: textField(fields, "abstract") ?? item.summary ?? null,
      publication_date: item.published_at?.slice(0, 10) ?? null,
    };
  }
  if (target === "task") {
    return {
      user_id: userId,
      title,
      description: textField(fields, "description") ?? item.summary ?? item.url ?? null,
      completed: false,
      priority: textField(fields, "priority") ?? "medium",
      category: "Feeds",
      due_date: null,
    };
  }
  const body = [`# ${title}`, "", item.summary ?? "", item.url ? `Source: ${item.url}` : ""]
    .filter((line) => line !== "")
    .join("\n");
  return {
    user_id: userId,
    title,
    markdown_body: textField(fields, "markdown_body") ?? body,
    tags: [],
    linked_entity_ids: [],
  };
}

async function createDemoPromotion(
  current: FeedItem,
  userId: string,
  target: FeedPromoteTarget,
  fields: Record<string, unknown>,
): Promise<PromoteResponse> {
  const { data, error } = await supabase
    .from(PROMOTE_TABLES[target])
    .insert(demoPromotionRow(target, current, fields, userId))
    .select("*")
    .single();
  if (error || !data) throw error ?? new Error("Failed to create promoted entity");
  return linkExistingEntity(current, userId, target, data as { id: string });
}

async function createServerPromotion(
  current: FeedItem,
  target: FeedPromoteTarget,
  fields: Record<string, unknown>,
): Promise<PromoteOutcome> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) return { kind: "signed-out" };
  const response = await fetch(
    `${getApiBaseUrl()}/feed-items/${encodeURIComponent(current.id)}/promote`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ target, ...fields }),
    },
  );
  if (response.status === 409) return { kind: "conflict" };
  const body = await response.json();
  if (!response.ok) throw new Error(extractApiErrorMessage(body, "Failed to promote feed item"));
  return { kind: "promoted", promoted: body as PromoteResponse, linked: false };
}

/** Resolve what to link or create for a lead without any preview of its own. */
async function confirmLegacyPromotion(
  current: FeedItem,
  userId: string,
  target: FeedPromoteTarget,
): Promise<{ cancelled: true } | { cancelled: false; reuse: { id: string } | null }> {
  const existingPaper = target === "paper" ? await findExistingPaper(current, userId) : null;
  const confirmation = existingPaper
    ? `Link "${current.title}" to the existing paper "${existingPaper.title}"?`
    : `Promote "${current.title}" to ${target}? This creates a new ${target}.`;
  return window.confirm(confirmation)
    ? { cancelled: false, reuse: existingPaper }
    : { cancelled: true };
}

/**
 * Promote one lead. Without `confirmed` the caller has not previewed it, so a
 * confirm() prompt guards the write; with it, `fields` and `reuseEntityId`
 * come from the preview the user just approved.
 */
export async function promoteLead(
  current: FeedItem,
  userId: string,
  target: FeedPromoteTarget,
  options: PromoteOptions = {},
): Promise<PromoteOutcome> {
  let reuse: { id: string } | null = options.reuseEntityId ? { id: options.reuseEntityId } : null;
  if (!options.confirmed) {
    const decision = await confirmLegacyPromotion(current, userId, target);
    if (decision.cancelled) return { kind: "cancelled" };
    reuse = decision.reuse;
  }
  if (reuse) {
    return {
      kind: "promoted",
      promoted: await linkExistingEntity(current, userId, target, reuse),
      linked: true,
    };
  }
  const fields = {
    ...(target === "paper" ? buildPromotePaperFields(current) : {}),
    ...options.fields,
  };
  if (isDemoMode) {
    return {
      kind: "promoted",
      promoted: await createDemoPromotion(current, userId, target, fields),
      linked: false,
    };
  }
  return createServerPromotion(current, target, fields);
}

/** Why a lead cannot be promoted right now, or null when it can. */
export function promotionBlock(current: FeedItem | undefined) {
  if (!current) return { level: "error", message: "Feed item not found. Refresh and try again." } as const;
  if (current.status === "promoted") {
    return { level: "info", message: "Already promoted — no duplicate created." } as const;
  }
  if (current.status === "archived") {
    return { level: "error", message: "Archived items can't be promoted. Mark it new first." } as const;
  }
  return null;
}

const DESTINATION_VIEWS = { paper: "papers", task: "tasks", note: "notes" } as const;

export function promotionDestinationKey(target: FeedPromoteTarget, entityId: string) {
  return `${target}:${entityId}`;
}

export type FeedDestination =
  | { kind: "open"; target: FeedPromoteTarget; href: string }
  | { kind: "missing"; target: FeedPromoteTarget }
  | { kind: "unrecorded" };

/**
 * Where a promoted lead's saved copy lives, from its persisted promotion
 * metadata. `missingKeys` are destinations a lookup found deleted.
 */
export function feedDestinationOf(
  item: FeedItem,
  missingKeys: ReadonlySet<string>,
): FeedDestination | null {
  if (item.status !== "promoted") return null;
  const promotion = feedPromotionOf(item);
  if (!promotion) return { kind: "unrecorded" };
  const { target, entityId } = promotion;
  if (missingKeys.has(promotionDestinationKey(target, entityId))) {
    return { kind: "missing", target };
  }
  return {
    kind: "open",
    target,
    href: `/${DESTINATION_VIEWS[target]}/${encodeURIComponent(entityId)}`,
  };
}
