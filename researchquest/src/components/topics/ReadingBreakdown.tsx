import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";
import { useLibraryStore } from "../../store/libraryStore";
import type { ReadingStatus } from "../../types/database";

const STATUSES: readonly ReadingStatus[] = ["To Read", "Reading", "Read"];

type Linked = { papers: { status?: ReadingStatus } | { status?: ReadingStatus }[] | null };

interface ReadingBreakdownProps {
  topicId: string;
  userId: string;
  /** Changes whenever the topic's linked papers may have. */
  links: unknown;
}

/** How much of a topic's reading is left, counted over every linked paper. */
export function ReadingBreakdown({ topicId, userId, links }: ReadingBreakdownProps) {
  // An edited paper (here or on another device) changes the library list.
  const library = useLibraryStore((state) => state.papers);
  const [held, setHeld] = useState<{ topicId: string; counts: number[] } | null>(null);

  useEffect(() => {
    let active = true;
    void supabase
      .from("topic_papers")
      .select("paper_id, papers(status)", { count: "exact" })
      .eq("topic_id", topicId)
      .eq("user_id", userId)
      .then(({ data, error, count }) => {
        if (!active) return;
        const rows = (data ?? []) as unknown as Linked[];
        // Say nothing rather than report a partial total.
        if (error || rows.length === 0 || (count ?? 0) > rows.length) return setHeld(null);
        const statuses = rows.map((row) => [row.papers].flat()[0]?.status);
        setHeld({ topicId, counts: STATUSES.map((status) => statuses.filter((s) => s === status).length) });
      });
    return () => {
      active = false;
    };
  }, [library, links, topicId, userId]);

  if (held?.topicId !== topicId) return null;
  return (
    <p aria-label="Reading progress" role="group" className="text-small text-text-secondary">
      Linked papers: {STATUSES.map((status, index) => `${held.counts[index]} ${status}`).join(" · ")}
    </p>
  );
}
