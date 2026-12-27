import { removeKeptEdits } from "./rowSaves";
import { removeAllNoteDrafts } from "../utils/noteDraft";
import { storedKeys } from "../utils/storageKeys";

/** Where one account's typed but unsaved text is kept on this device. */
export const todayDraftKey = (userId: string) => `researchquest-today-draft:${encodeURIComponent(userId)}`;
export const learningDraftKey = (userId: string) => `rq_learning_handoff_draft_${userId}`;
export const ideaEditPrefix = (userId: string) => `rq:idea-edit:${userId}:`;
export const paperEditPrefix = (userId: string) => `rq:paper-edit:${userId}:`;

/** Remove all of it. Throws if storage does. */
export function removeUnsavedText(userId: string): void {
  removeAllNoteDrafts(userId);
  removeKeptEdits(userId);
  for (const prefix of [ideaEditPrefix(userId), paperEditPrefix(userId)]) {
    storedKeys(prefix).forEach((key) => localStorage.removeItem(key));
  }
  localStorage.removeItem(todayDraftKey(userId));
  localStorage.removeItem(learningDraftKey(userId));
}
