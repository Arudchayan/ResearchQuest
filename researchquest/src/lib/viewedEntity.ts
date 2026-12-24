import type { AppView } from "./router";

export type ViewedEntityKind = "note" | "paper" | "idea";

export interface ViewedEntityRef {
  id: string;
  type: ViewedEntityKind;
}

interface SelectedEntities {
  note: { id: string } | null;
  paper: { id: string } | null;
  idea: { id: string } | null;
}

/**
 * Notes, papers, and ideas keep independent selected* slots. Backlinks must
 * follow the current view: routes without a current note/paper/idea expose
 * no entity, even when a previously selected record is still retained.
 */
export function resolveViewedEntity(
  currentView: AppView,
  selected: SelectedEntities,
): ViewedEntityRef | null {
  switch (currentView) {
    case "notes":
      return selected.note ? { id: selected.note.id, type: "note" } : null;
    case "papers":
      return selected.paper ? { id: selected.paper.id, type: "paper" } : null;
    case "ideas":
      return selected.idea ? { id: selected.idea.id, type: "idea" } : null;
    case "insights":
    case "dashboard":
    case "tasks":
    case "topics":
    case "feeds":
    case "focus":
      return null;
    default: {
      const _exhaustive: never = currentView;
      return _exhaustive;
    }
  }
}
