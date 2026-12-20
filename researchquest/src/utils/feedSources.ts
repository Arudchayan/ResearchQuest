import type { FeedSource } from "../types/database";

/** The stored feed source URL, if its config carries one. */
export function feedSourceUrl(config: unknown): string | null {
  if (
    typeof config === "object" &&
    config !== null &&
    "url" in config &&
    typeof (config as { url?: unknown }).url === "string"
  ) {
    return (config as { url: string }).url;
  }
  return null;
}

export interface FeedSourceAttribution {
  state: "known" | "unattributed" | "removed" | "unknown";
  label: string;
}

/**
 * Truthful attribution for a lead. A null `source_id` was never linked (or its
 * source was deleted — the foreign key clears it), so it reads Unattributed.
 * An id that is not among the loaded sources is only called "removed" once the
 * source list actually loaded; otherwise the lead says it cannot tell.
 */
export function feedSourceAttribution(
  sourceId: string | null | undefined,
  sources: readonly Pick<FeedSource, "id" | "name">[],
  sourcesLoaded: boolean,
): FeedSourceAttribution {
  if (!sourceId) return { state: "unattributed", label: "Unattributed" };
  const source = sources.find((candidate) => candidate.id === sourceId);
  if (source) return { state: "known", label: source.name };
  return sourcesLoaded
    ? { state: "removed", label: "Removed source" }
    : { state: "unknown", label: "Source unavailable" };
}
