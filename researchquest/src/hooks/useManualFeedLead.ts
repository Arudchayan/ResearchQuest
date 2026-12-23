import { useCallback, useState } from "react";
import { toast } from "sonner";
import { supabase } from "../lib/supabase";
import type { FeedItem, FeedItemType } from "../types/database";
import { logger } from "../utils/logger";
import { isValidUrl } from "../utils/security";
import { FEED_ITEM_TYPES } from "../lib/feedFilters";

export interface ManualLeadDraft {
  title: string;
  type: FeedItemType;
  url: string;
  sourceId: string | null;
}

const MAX_TITLE_LENGTH = 500;

/** First problem with a manual lead, or null when it can be saved. */
export function validateManualLead(
  draft: ManualLeadDraft,
  knownSourceIds: readonly string[],
): string | null {
  const title = draft.title.trim();
  if (!title) return "Lead title is required.";
  if (title.length > MAX_TITLE_LENGTH) {
    return `Lead title must be at most ${MAX_TITLE_LENGTH} characters.`;
  }
  if (!(FEED_ITEM_TYPES as readonly string[]).includes(draft.type)) {
    return "Pick a valid lead type.";
  }
  const url = draft.url.trim();
  if (url && !isValidUrl(url)) {
    return "Lead URL must start with http:// or https://.";
  }
  if (draft.sourceId && !knownSourceIds.includes(draft.sourceId)) {
    return "That source no longer exists. Pick another or leave it blank.";
  }
  return null;
}

/**
 * Capture a lead by hand when no agent or API key is connected. It lands in
 * the same inbox with the same "new" status, so triage works unchanged.
 */
export function useManualFeedLead(userId: string | undefined) {
  const [saving, setSaving] = useState(false);

  const createLead = useCallback(
    async (draft: ManualLeadDraft, knownSourceIds: readonly string[]) => {
      if (!userId) {
        toast.error("You must be logged in to add a lead");
        return null;
      }
      const problem = validateManualLead(draft, knownSourceIds);
      if (problem) {
        toast.error(problem);
        return null;
      }
      setSaving(true);
      try {
        const { data, error } = await supabase
          .from("feed_items")
          .insert({
            user_id: userId,
            source_id: draft.sourceId,
            type: draft.type,
            title: draft.title.trim(),
            url: draft.url.trim() || null,
            status: "new",
            payload: { captured_manually: true },
          })
          .select("*")
          .single();
        if (error || !data) {
          logger.error("Failed to add manual feed lead", error);
          toast.error("Couldn't add the lead. Retry?");
          return null;
        }
        toast.success("Lead added to your inbox");
        return data as FeedItem;
      } finally {
        setSaving(false);
      }
    },
    [userId],
  );

  return { saving, createLead };
}

/** Form visibility plus save-and-close, for the Feeds "Add lead" flow. */
export function useFeedLeadCapture(
  userId: string | undefined,
  sourceIds: readonly string[],
  onCreated: () => void,
) {
  const [open, setOpen] = useState(false);
  const { saving, createLead } = useManualFeedLead(userId);
  const save = async (draft: ManualLeadDraft) => {
    const created = await createLead(draft, sourceIds);
    if (!created) return false;
    setOpen(false);
    onCreated();
    return true;
  };
  return { open, setOpen, saving, save };
}
