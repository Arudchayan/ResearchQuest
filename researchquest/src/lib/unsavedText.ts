import { useEffect, useRef } from "react";
import { removeKeptEdits } from "./rowSaves";
import { removeAllNoteDrafts } from "../utils/noteDraft";
import { storedKeys } from "../utils/storageKeys";

/** Where one account's typed but unsaved text is kept on this device. */
export const todayDraftKey = (userId: string) => `researchquest-today-draft:${encodeURIComponent(userId)}`;
export const learningDraftKey = (userId: string) => `rq_learning_handoff_draft_${userId}`;
export const ideaEditPrefix = (userId: string) => `rq:idea-edit:${userId}:`;

/** Remove all of it. Throws if storage does. */
export function removeUnsavedText(userId: string): void {
  removeAllNoteDrafts(userId);
  removeKeptEdits(userId);
  storedKeys(ideaEditPrefix(userId)).forEach((key) => localStorage.removeItem(key));
  localStorage.removeItem(todayDraftKey(userId));
  localStorage.removeItem(learningDraftKey(userId));
}

interface OpenForm {
  /** What the text belongs to, as in "paper details". */
  label: string;
  save: () => Promise<unknown>;
  /** Saved without asking, as it would be a moment later. */
  autosaves?: boolean;
}

const openForms = new Set<{ readonly current: OpenForm | null }>();

/** Say what an open form holds that is stored nowhere, or null when it holds nothing. */
export function useUnsavedForm(form: OpenForm | null): void {
  const latest = useRef(form);
  latest.current = form;
  const hasText = form !== null;
  useEffect(() => {
    if (!hasText) return;
    openForms.add(latest);
    return () => void openForms.delete(latest);
  }, [hasText]);
}

export const unsavedForms = (): OpenForm[] => [...openForms].flatMap(({ current }) => current ?? []);
