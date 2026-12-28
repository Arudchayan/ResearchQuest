import type { Idea, IdeaStage } from "../../types/database";
import { IDEA_CRITERIA_MAX_LENGTH, IDEA_DESCRIPTION_MAX_LENGTH, IDEA_TITLE_MAX_LENGTH } from "../../lib/ideaLimits";
import { storeText } from "../../lib/signedOut";
import { ideaEditPrefix } from "../../lib/unsavedText";
import { storedKeys } from "../../utils/storageKeys";

/** An idea's own words as the form shows them, with the two facts older kept edits also hold. */
export interface IdeaEdit {
  title: string;
  description: string;
  stage: IdeaStage;
  success: string;
  falsification: string;
  reviewDate: string;
}

export interface KeptIdeaEdit {
  edit: IdeaEdit;
  /** The stored values the edit was typed over, so a save can tell what changed elsewhere since. */
  base: IdeaEdit;
}

/** The form for a new idea, as it starts. */
export const EMPTY_IDEA = { title: "", description: "", stage: "Seed" as IdeaStage };

export const editOf = (idea: Idea): IdeaEdit => ({
  title: idea.title,
  description: idea.description ?? "",
  stage: idea.stage,
  success: idea.success_criteria ?? "",
  falsification: idea.falsification_criteria ?? "",
  reviewDate: idea.next_review_date ?? "",
});

/** The columns an edit is stored in. */
export const ideaColumns = (edit: IdeaEdit): Partial<Idea> => ({
  title: edit.title,
  description: edit.description,
  stage: edit.stage,
  success_criteria: edit.success,
  falsification_criteria: edit.falsification,
  next_review_date: edit.reviewDate || null,
});

const LIMITS = {
  title: IDEA_TITLE_MAX_LENGTH,
  description: IDEA_DESCRIPTION_MAX_LENGTH,
  success: IDEA_CRITERIA_MAX_LENGTH,
  falsification: IDEA_CRITERIA_MAX_LENGTH,
} as const;
export type IdeaTextField = keyof typeof LIMITS;

/** What is wrong with a text: how far it is over its limit, or a title left blank. */
export function ideaTextProblem(field: IdeaTextField, text: string): string | undefined {
  const over = text.trim().length - LIMITS[field];
  if (over > 0) return `${over.toLocaleString()} characters over the limit of ${LIMITS[field].toLocaleString()}.`;
  return field === "title" && !text.trim() ? "An idea needs a title." : undefined;
}

/** The columns that were edited, and what is wrong with them. Text left alone is not held to its limit. */
export function ideaUpdates({ edit, base }: KeptIdeaEdit) {
  const columns = ideaColumns(edit);
  const before = ideaColumns(base);
  const updates = Object.fromEntries(
    Object.entries(columns).filter(([column, value]) => value !== before[column as keyof Idea]),
  ) as Partial<Idea>;
  const errors: Partial<Record<IdeaTextField, string | undefined>> = {};
  for (const field of Object.keys(LIMITS) as IdeaTextField[]) {
    if (edit[field] !== base[field]) errors[field] = ideaTextProblem(field, edit[field]);
  }
  return { updates, errors };
}

const keyFor = (userId: string, ideaId: string) => `${ideaEditPrefix(userId)}${ideaId}`;

/** Kept when the session ends under an open form, until the idea is opened again. */
export function keepIdeaEdit(userId: string, ideaId: string, kept: KeptIdeaEdit): void {
  try {
    storeText(userId, keyFor(userId, ideaId), JSON.stringify(kept));
  } catch {
    // Storage is full or unavailable: the session is over either way.
  }
}

const isEdit = (value: unknown): value is IdeaEdit =>
  ["title", "description", "stage", "success", "falsification", "reviewDate"]
    .every((field) => typeof (value as Record<string, unknown> | null | undefined)?.[field] === "string");

export function keptIdeaEdit(userId: string, ideaId: string): KeptIdeaEdit | null {
  try {
    const kept = JSON.parse(localStorage.getItem(keyFor(userId, ideaId)) ?? "null") as KeptIdeaEdit | null;
    return isEdit(kept?.edit) && isEdit(kept.base) ? kept : null;
  } catch {
    return null;
  }
}

export const dropIdeaEdit = (userId: string, ideaId: string) => localStorage.removeItem(keyFor(userId, ideaId));

export const keptIdeaEdits = (userId: string): [ideaId: string, kept: KeptIdeaEdit][] =>
  storedKeys(ideaEditPrefix(userId)).flatMap((key) => {
    const ideaId = key.slice(ideaEditPrefix(userId).length);
    const kept = keptIdeaEdit(userId, ideaId);
    return kept ? [[ideaId, kept] as [string, KeptIdeaEdit]] : [];
  });
