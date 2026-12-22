import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { logger } from "../utils/logger";

/** paper id -> ids of the topics it belongs to. */
export type PaperTopicLinks = Map<string, Set<string>>;

/**
 * Loads every paper/topic membership for the user while `enabled`. `version`
 * changes whenever memberships change (e.g. topic paper counts), which
 * refetches so a filter built on the result stays current without a reload.
 * Returns null until the first load finishes.
 */
export function usePaperTopicLinks(
  userId: string | undefined,
  enabled: boolean,
  version: string,
): PaperTopicLinks | null {
  const [links, setLinks] = useState<PaperTopicLinks | null>(null);

  useEffect(() => {
    if (!userId || !enabled) return;
    let active = true;
    void (async () => {
      const { data, error } = await supabase
        .from("topic_papers")
        .select("topic_id, paper_id")
        .eq("user_id", userId);
      if (!active) return;
      if (error) {
        logger.error("Failed to load paper topic memberships", error.message);
        return;
      }
      const next: PaperTopicLinks = new Map();
      for (const row of data ?? []) {
        const topics = next.get(row.paper_id) ?? new Set<string>();
        topics.add(row.topic_id);
        next.set(row.paper_id, topics);
      }
      setLinks(next);
    })();
    return () => {
      active = false;
    };
  }, [userId, enabled, version]);

  return links;
}
