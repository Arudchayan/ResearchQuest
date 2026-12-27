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
