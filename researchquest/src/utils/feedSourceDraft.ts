import type { FeedSource } from "../types/database";
import { isValidUrl } from "./security";

export const FEED_SOURCE_KINDS = ["rss", "arxiv", "jobs", "custom"] as const;
export type FeedSourceKind = (typeof FEED_SOURCE_KINDS)[number];

export interface FeedSourceDraft {
  name: string;
  kind: FeedSourceKind;
  url?: string;
}

export type FeedSourceDraftField = "name" | "kind" | "url";
export type FeedSourceDraftErrors = Partial<Record<FeedSourceDraftField, string>>;

/** Per-field problems with a draft, in form order. Name clashes are checked only when sources are given. */
export function draftFieldErrors(
  draft: FeedSourceDraft,
  sources: FeedSource[] = [],
): FeedSourceDraftErrors {
  const errors: FeedSourceDraftErrors = {};
  if (!draft.name.trim()) {
    errors.name = "Source name is required.";
  } else if (nameTaken(sources, draft.name)) {
    errors.name = "A source with this name already exists.";
  }
  if (!(FEED_SOURCE_KINDS as readonly string[]).includes(draft.kind)) {
    errors.kind = "Pick a valid source kind.";
  }
  if (draft.url?.trim() && !isValidUrl(draft.url.trim())) {
    errors.url = "Source URL must start with http:// or https://.";
  }
  return errors;
}

export function validateDraft(draft: FeedSourceDraft): string | null {
  const errors = draftFieldErrors(draft);
  return errors.name ?? errors.kind ?? errors.url ?? null;
}

export function nameTaken(sources: FeedSource[], name: string, exceptId?: string) {
  const wanted = name.trim().toLowerCase();
  return sources.some(
    (source) => source.id !== exceptId && source.name.trim().toLowerCase() === wanted,
  );
}

