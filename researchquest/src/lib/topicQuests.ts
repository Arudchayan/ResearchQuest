import { create } from "zustand";
import { isOverdue } from "../utils/time";
import type { TopicQuest } from "../types/database";
import { resetOnAccountChange } from "./accountState";

/**
 * A quest is open through its due day on the user's calendar. Expiry is derived
 * here on every read, so missed quests need no write: the row stays "active".
 */
export function questStatus(quest: TopicQuest): TopicQuest["status"] {
  return quest.status === "active" && isOverdue(quest.due_date) ? "expired" : quest.status;
}

export const isLiveQuest = (quest: TopicQuest) => questStatus(quest) === "active";

/** Quest id to the progress an unsaved advance started from. */
export const useQuestFailures = create<Record<string, number | undefined>>(() => ({}));

resetOnAccountChange(useQuestFailures);
