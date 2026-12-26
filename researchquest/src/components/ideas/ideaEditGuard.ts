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

export interface HeldIdeaEdit {
  edit: IdeaEdit;
  /** The stored values the edit was typed over. */
  base: IdeaEdit;
}

/** What was typed wins; fields left alone follow the stored idea. */
export function mergeIdeaEdit({ edit, base }: HeldIdeaEdit, stored: IdeaEdit): IdeaEdit {
  const merged = { ...stored };
  for (const field of Object.keys(edit) as (keyof IdeaEdit)[]) {
    if (edit[field] !== base[field]) Object.assign(merged, { [field]: edit[field] });
  }
  return merged;
}

/**
 * What an edit counts as typed over once `stored` moved on: a field still being
 * edited keeps its first base, so saving it can tell that it changed elsewhere.
 */
export function ideaEditBase(previous: HeldIdeaEdit | undefined, edit: IdeaEdit, stored: IdeaEdit): IdeaEdit {
  const base = { ...stored };
  for (const field of Object.keys(edit) as (keyof IdeaEdit)[]) {
    if (previous && edit[field] !== stored[field] && previous.edit[field] !== previous.base[field]) {
      Object.assign(base, { [field]: previous.base[field] });
    }
  }
  return base;
}

/**
 * Unsaved idea edits, held in this tab until saved or discarded, so that Back,
 * a view switch or a jump to another record cannot lose them.
 */
const held = new Map<string, HeldIdeaEdit>();

/** The mounted editor's save; false when the edit is still unsaved. */
export const openIdeaEditor: { save: () => Promise<boolean> } = { save: async () => false };

export const ideaEditKey = (userId: string | undefined, ideaId: string) => `${userId}:${ideaId}`;

const warn = (event: BeforeUnloadEvent) => {
  event.preventDefault();
  event.returnValue = "";
};

export const heldIdeaEdit = (key: string) => held.get(key);

export function holdIdeaEdit(key: string, edit: HeldIdeaEdit) {
  held.set(key, edit);
  window.addEventListener("beforeunload", warn);
}

export function dropIdeaEdit(key: string) {
  held.delete(key);
  if (!held.size) window.removeEventListener("beforeunload", warn);
}
