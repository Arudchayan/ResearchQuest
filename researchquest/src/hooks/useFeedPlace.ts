import { useEffect, useRef, useState } from "react";
import { onAccountChange } from "../lib/accountState";

export const feedLeadDomId = (itemId: string) => `feed-lead-${itemId}`;

/** Where the reader was when they left for a saved result. Survives the view remounting. */
let leftFrom: { scope: string; itemId: string } | null = null;
onAccountChange(() => { leftFrom = null; });

/**
 * Keeps the reader's place in the inbox: returns them to the lead they opened a
 * result from, and moves focus along after a card is triaged.
 */
export function useFeedPlace(
  scope: string,
  list: {
    items: { id: string }[];
    loaded: boolean;
    loadingOlder: boolean;
    hasMore: boolean;
    error: string | null;
    loadOlder: () => unknown;
  },
) {
  const { items, loaded, loadingOlder, hasMore, error, loadOlder } = list;
  const paged = useRef(0);
  const returning = useRef<typeof leftFrom>(null);
  const [handoff, setHandoff] = useState<{ from: string; next?: string } | null>(null);

  useEffect(() => {
    // Taken up only while the inbox is still loading, which is how an arrival
    // looks. The view being left is loaded, so it cannot use up its own note.
    // (The app may keep that view and reconnect it rather than mount a new one.)
    if (!loaded) {
      returning.current = leftFrom;
      paged.current = 0;
      return;
    }
    const place = returning.current;
    if (!place || loadingOlder) return;
    const sameList = place.scope === scope;
    const found = sameList && items.some((item) => item.id === place.itemId);
    // Page back down to the lead, giving up once a page stops adding rows.
    if (!found && sameList && hasMore && !error && items.length > paged.current) {
      paged.current = items.length;
      void loadOlder();
      return;
    }
    if (found) {
      const card = document.getElementById(feedLeadDomId(place.itemId));
      card?.scrollIntoView({ block: "center" });
      card?.focus({ preventScroll: true });
    }
    returning.current = null;
    leftFrom = null;
  }, [error, hasMore, items, loadOlder, loaded, loadingOlder, scope]);

  // Heard on the window: the app's link interceptor navigates from the document,
  // and the card can be gone before a React handler would run.
  useEffect(() => {
    const remember = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      const card = link?.closest("[data-feed-lead]");
      if (!card || link?.getAttribute("target")) return;
      leftFrom = { scope, itemId: card.getAttribute("data-feed-lead")! };
    };
    window.addEventListener("click", remember, true);
    return () => window.removeEventListener("click", remember, true);
  }, [scope]);

  useEffect(() => {
    if (!handoff) return;
    // After a closing dialog has had its turn at returning focus.
    const timer = setTimeout(() => {
      const active = document.activeElement;
      const card = document.getElementById(feedLeadDomId(handoff.from));
      // Never pull focus back from wherever the reader has moved since.
      if (!active || active === document.body || active.id === "main-content" || card?.contains(active)) {
        const next = handoff.next ? document.getElementById(feedLeadDomId(handoff.next)) : null;
        (next ?? document.querySelector<HTMLElement>("[data-feed-end]"))?.focus();
      }
      setHandoff(null);
    });
    return () => clearTimeout(timer);
  }, [handoff]);

  return {
    /** Run a card action; if it succeeds, focus the lead that followed this one. */
    async triage(itemId: string, action: () => Promise<unknown>) {
      const next = items[items.findIndex((item) => item.id === itemId) + 1]?.id;
      if (await action()) setHandoff({ from: itemId, next });
    },
  };
}
