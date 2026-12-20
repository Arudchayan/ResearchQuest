import { useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";
import {
  feedPromotionOf,
  promotionDestinationKey,
  PROMOTE_TABLES,
} from "../lib/feedPromotions";
import type { FeedItem, FeedPromoteTarget } from "../types/database";
import { logger } from "../utils/logger";

const EMPTY: ReadonlySet<string> = new Set();

/**
 * Keys (`target:id`) of promoted leads whose saved destination no longer
 * exists. A failed lookup reports nothing missing, so a link is never hidden
 * on a guess.
 */
export function useFeedPromotionDestinations(
  userId: string | undefined,
  items: readonly FeedItem[],
): ReadonlySet<string> {
  const [missing, setMissing] = useState<{ scope: string; keys: ReadonlySet<string> }>({
    scope: "",
    keys: EMPTY,
  });
  const idsByTarget = useMemo(() => {
    const grouped = new Map<FeedPromoteTarget, Set<string>>();
    for (const item of items) {
      const promotion = item.status === "promoted" ? feedPromotionOf(item) : null;
      if (!promotion) continue;
      const ids = grouped.get(promotion.target) ?? new Set<string>();
      ids.add(promotion.entityId);
      grouped.set(promotion.target, ids);
    }
    return grouped;
  }, [items]);
  const scope = userId
    ? [...idsByTarget].map(([target, ids]) => `${target}:${[...ids].sort().join(",")}`).sort().join("|")
    : "";

  useEffect(() => {
    if (!userId || !scope) return;
    let active = true;
    void (async () => {
      const gone = new Set<string>();
      try {
        for (const [target, ids] of idsByTarget) {
          const { data, error } = await supabase
            .from(PROMOTE_TABLES[target])
            .select("id")
            .eq("user_id", userId)
            .in("id", [...ids]);
          if (error) throw error;
          const found = new Set((data ?? []).map((row: { id: string }) => row.id));
          for (const id of ids) {
            if (!found.has(id)) gone.add(promotionDestinationKey(target, id));
          }
        }
        if (active) setMissing({ scope, keys: gone });
      } catch (error) {
        logger.error("Failed to check promoted destinations", error);
      }
    })();
    return () => {
      active = false;
    };
  }, [scope, userId]);

  return missing.scope === scope ? missing.keys : EMPTY;
}
