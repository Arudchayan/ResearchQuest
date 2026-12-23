import type { FeedDismissReason, FeedItem } from "../types/database";

export const DISMISS_REASONS: Record<FeedDismissReason, string> = {
  outside_scope: "Outside scope",
  already_considered: "Already considered",
  insufficient_detail: "Insufficient detail",
  other: "Other",
};

/**
 * How the lead arrived, when the stored row proves it: the ingest API stamps
 * what it receives and the Add lead form marks what is typed in. Leads from
 * before either mark get no label.
 */
export function feedIntakeLabel({ payload }: Pick<FeedItem, "payload">): string | null {
  if (payload?.["submitted_via"] === "api") return "Sent through the API";
  return payload?.["captured_manually"] === true ? "Added by hand" : null;
}
