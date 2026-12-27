import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { parseRoute } from "../../lib/router";
import { navigateToView, pathForView, subscribeSoftNavigation } from "../../lib/softNavigation";
import { useAppStore } from "../../store/appStore";
import { dropIdeaEdit, heldIdeaEdit, ideaEditKey } from "./ideaEditGuard";
import type { IdeaSortOption } from "./ideaBoardData";
import type { IdeaBoardView } from "./IdeaBoardViews";
import { onAccountChange } from "../../lib/accountState";

/** The filters and view each account last used, for the way back to the board. */
export const ideaBoardPlaces = new Map<string | undefined, IdeaBoardPlace>();
onAccountChange(() => ideaBoardPlaces.clear());

interface IdeaBoardPlace {
  searchQuery: string;
  sortOption: IdeaSortOption;
  topicId: string;
  layout: "columns" | "list";
  view: IdeaBoardView;
}

export const FIRST_IDEA_BOARD_PLACE: IdeaBoardPlace = {
  searchQuery: "", sortOption: "updated_desc", topicId: "", layout: "columns", view: "board",
};

/** Keeps the open idea and `/ideas/:id` in step, so links and Back work. */
export function useIdeaBoardRoute() {
  const userId = useAppStore((state) => state.user?.id);
  const selectedId = useAppStore((state) => state.selectedIdea?.id ?? null);
  const previous = useRef(selectedId);
  // The card to bring back into view, once it is on the page.
  const reveal = useRef(selectedId);

  useEffect(() => {
    const open = useAppStore.getState().selectedIdea?.id;
    if (open && window.location.pathname === pathForView("ideas")) {
      window.history.replaceState(window.history.state, "", pathForView("ideas", open));
    }
    // Back, Forward or a link to the board itself closes the open idea.
    const closeOnBoard = () => {
      const route = parseRoute(window.location.pathname);
      if (route.view === "ideas" && !route.itemId) useAppStore.getState().setSelectedIdea(null);
    };
    window.addEventListener("popstate", closeOnBoard);
    const unsubscribe = subscribeSoftNavigation(closeOnBoard);
    return () => {
      window.removeEventListener("popstate", closeOnBoard);
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    const before = previous.current;
    previous.current = selectedId;
    if (before === selectedId) return;
    reveal.current = selectedId ?? before;
    const key = before ? ideaEditKey(userId, before) : "";
    if (heldIdeaEdit(key)) {
      // A deleted idea has nothing to come back to.
      if (useAppStore.getState().ideas.some((idea) => idea.id === before)) {
        toast.info("Your unsaved edits are kept in this tab. Reopen the idea to finish them.");
      } else dropIdeaEdit(key);
    }
    const route = parseRoute(window.location.pathname);
    if (route.view !== "ideas") return;
    if (selectedId) {
      if (route.itemId !== selectedId) navigateToView("ideas", pathForView("ideas", selectedId));
    } else if (route.itemId === before) {
      navigateToView("ideas", pathForView("ideas"));
    }
  }, [selectedId, userId]);

  useEffect(() => {
    if (!reveal.current) return;
    const card = document.querySelector<HTMLElement>(`[data-idea-card="${CSS.escape(reveal.current)}"]`);
    if (!card) return;
    reveal.current = null;
    card.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    if (!selectedId && document.activeElement === document.body) card.focus({ preventScroll: true });
  });
}
