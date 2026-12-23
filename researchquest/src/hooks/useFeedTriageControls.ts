import { createElement, lazy, Suspense, useState } from "react";
import type { FeedTriagePatch } from "./useFeedItems";
import type { FeedView } from "../lib/feedFilters";
import type { FeedItem } from "../types/database";

const FeedTriageDialog = lazy(() => import("../components/feeds/FeedTriageDialog"));

/** The pin and details controls of a card, and the dialog they open. */
export function useFeedTriageControls(
  available: boolean,
  view: FeedView,
  /** Runs a write and moves focus on when it takes the card away. */
  movingOn: (itemId: string, action: () => Promise<unknown>) => Promise<void>,
  update: (itemId: string, patch: FeedTriagePatch, options?: { receipt: string }) => Promise<boolean>,
) {
  const [detailed, setDetailed] = useState<FeedItem | null>(null);

  const pin = (lead: FeedItem) => {
    const write = () => update(lead.id, { pinned_at: lead.pinned_at ? null : new Date().toISOString() });
    // Only the pinned view loses the card it unpins.
    void (view === "pinned" ? movingOn(lead.id, write) : write());
  };

  const save = async (lead: FeedItem, patch: FeedTriagePatch) => {
    let saved = false;
    const write = async () => {
      saved = await update(lead.id, patch, { receipt: "Lead saved" });
      return saved;
    };
    // Focus moves on only when the save takes the lead out of the queue.
    await (patch.status || patch.snoozed_until ? movingOn(lead.id, write) : write());
    return saved;
  };

  return {
    cardProps: available ? { onPin: pin, onDetails: setDetailed } : {},
    dialog: detailed && createElement(
      Suspense,
      { fallback: null },
      createElement(FeedTriageDialog, {
        key: detailed.id,
        item: detailed,
        onSave: (patch) => save(detailed, patch),
        onClose: () => setDetailed(null),
      }),
    ),
  };
}
