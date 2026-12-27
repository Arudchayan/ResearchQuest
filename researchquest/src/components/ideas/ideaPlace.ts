import { onAccountChange } from "../../lib/accountState";
import { NO_IDEA_FILTERS, type IdeaFilters, type IdeaSort } from "./ideaFilters";

export type IdeaLayout = "list" | "board";

/** How each account last left the view, for the way back from an open source or note. */
export interface IdeaPlace {
  query: string;
  filters: IdeaFilters;
  sort: IdeaSort;
  layout: IdeaLayout;
}

const places = new Map<string | undefined, IdeaPlace>();
onAccountChange(() => places.clear());

const layoutKey = (userId: string) => `rq_idea_layout_${userId}`;

/** List or board is a habit, so it is also kept on this device. A search is not. */
function storedLayout(userId: string | undefined): IdeaLayout {
  try {
    return userId && localStorage.getItem(layoutKey(userId)) === "board" ? "board" : "list";
  } catch {
    return "list";
  }
}

export const ideaPlace = (userId: string | undefined): IdeaPlace =>
  places.get(userId) ?? { query: "", filters: NO_IDEA_FILTERS, sort: "updated_desc", layout: storedLayout(userId) };

export function keepIdeaPlace(userId: string | undefined, place: IdeaPlace): void {
  places.set(userId, place);
  if (!userId) return;
  try {
    if (place.layout === "board") localStorage.setItem(layoutKey(userId), "board");
    else localStorage.removeItem(layoutKey(userId));
  } catch {
    // Storage may be full or blocked; the choice still holds for this visit.
  }
}

/** For the deletion of an account. */
export const forgetIdeaLayout = (userId: string): void => localStorage.removeItem(layoutKey(userId));
