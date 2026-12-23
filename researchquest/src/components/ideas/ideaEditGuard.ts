import type { IdeaStage } from "../../types/database";

/** The editable fields of an idea, as typed. */
export interface IdeaEdit {
  title: string;
  description: string;
  stage: IdeaStage;
  success: string;
  falsification: string;
  reviewDate: string;
}

/**
 * Unsaved idea edits, held in this tab until saved or discarded, so that Back,
 * a view switch or a jump to another record cannot lose them.
 */
const held = new Map<string, IdeaEdit>();

/** The mounted editor's save; false when the edit is still unsaved. */
export const openIdeaEditor: { save: () => Promise<boolean> } = { save: async () => false };

export const ideaEditKey = (userId: string | undefined, ideaId: string) => `${userId}:${ideaId}`;

const warn = (event: BeforeUnloadEvent) => {
  event.preventDefault();
  event.returnValue = "";
};

export const heldIdeaEdit = (key: string) => held.get(key);

export function holdIdeaEdit(key: string, edit: IdeaEdit) {
  held.set(key, edit);
  window.addEventListener("beforeunload", warn);
}

export function dropIdeaEdit(key: string) {
  held.delete(key);
  if (!held.size) window.removeEventListener("beforeunload", warn);
}
