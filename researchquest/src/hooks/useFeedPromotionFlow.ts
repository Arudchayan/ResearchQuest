import { useState } from "react";
import type { FeedPromoteTarget } from "../types/database";
import type { FeedItem } from "../types/database";
import type { FeedPromotionPreview, PromoteOptions } from "./useFeedItems";

/**
 * Two-step promotion: preview a lead first, then commit it. The preview is
 * held here, so dismissing it writes nothing and leaves the lead's status
 * alone.
 */
export function useFeedPromotionFlow(actions: {
  previewFeedPromotion: (
    itemId: string,
    target: FeedPromoteTarget,
  ) => Promise<FeedPromotionPreview | null>;
  promoteFeedItem: (
    itemId: string,
    target: FeedPromoteTarget,
    options?: PromoteOptions,
  ) => Promise<unknown>;
}) {
  const [promotion, setPromotion] = useState<FeedPromotionPreview | null>(null);

  const requestPromotion = async (item: Pick<FeedItem, "id">, target: FeedPromoteTarget) => {
    const preview = await actions.previewFeedPromotion(item.id, target);
    if (preview) setPromotion(preview);
  };

  const confirmPromotion = async (options: PromoteOptions) => {
    if (!promotion) return;
    const promoted = await actions.promoteFeedItem(promotion.item.id, promotion.target, options);
    if (promoted) setPromotion(null);
  };

  return {
    promotion,
    requestPromotion,
    confirmPromotion,
    cancelPromotion: () => setPromotion(null),
  };
}
