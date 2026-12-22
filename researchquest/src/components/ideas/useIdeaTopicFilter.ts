import { useEffect, useMemo, useState } from "react";
import { supabase } from "../../lib/supabase";
import { logger } from "../../utils/logger";

/**
 * Idea ids assigned to `topicId` through topic_ideas. `refreshKey` re-reads the
 * links (for example after the idea details close and topics may have changed).
 */
export function useIdeaTopicFilter(
  userId: string | undefined,
  topicId: string,
  refreshKey: unknown,
) {
  const [linked, setLinked] = useState<{ topicId: string; ids: Set<string> } | null>(null);

  useEffect(() => {
    if (!userId || !topicId) return;
    let active = true;
    void supabase
      .from("topic_ideas")
      .select("idea_id")
      .eq("topic_id", topicId)
      .eq("user_id", userId)
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          logger.error("Failed to load topic ideas", error.message);
          return;
        }
        setLinked({
          topicId,
          ids: new Set((data ?? []).map((row: { idea_id: string }) => row.idea_id)),
        });
      });
    return () => {
      active = false;
    };
  }, [userId, topicId, refreshKey]);

  return useMemo(
    () => (!topicId ? null : linked?.topicId === topicId ? linked.ids : new Set<string>()),
    [topicId, linked],
  );
}
