import type { FeedSource } from "../types/database";
import { isValidUrl } from "./security";

export const FEED_SOURCE_KINDS = ["rss", "arxiv", "jobs", "custom"] as const;
export type FeedSourceKind = (typeof FEED_SOURCE_KINDS)[number];

export interface FeedSourceDraft {
  name: string;
  kind: FeedSourceKind;
  url?: string;
}

export function validateDraft(draft: FeedSourceDraft): string | null {
  if (!draft.name.trim()) return "Source name is required.";
  if (!(FEED_SOURCE_KINDS as readonly string[]).includes(draft.kind)) {
    return "Pick a valid source kind.";
  }
  if (draft.url?.trim() && !isValidUrl(draft.url.trim())) {
    return "Source URL must start with http:// or https://.";
  }
  return null;
}

export function nameTaken(sources: FeedSource[], name: string, exceptId?: string) {
  const wanted = name.trim().toLowerCase();
  return sources.some(
    (source) => source.id !== exceptId && source.name.trim().toLowerCase() === wanted,
  );
}

