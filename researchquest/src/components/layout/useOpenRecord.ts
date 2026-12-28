import { useRef, useState } from "react";
import { selectLibraryItem } from "../../lib/libraryQueries";
import { askBeforeLeaving } from "../../lib/unsavedText";
import { navigateToView, pathForView } from "../../lib/softNavigation";
import { resolveViewedEntity } from "../../lib/viewedEntity";
import { useAppStore } from "../../store/appStore";
import type { Idea, Note, Paper } from "../../types/database";
import { logger } from "../../utils/logger";

export type OpenStatus = "pending" | "unavailable" | "error";

/** Where the reader is: the URL plus the record on screen. */
function currentTarget(): string {
  const state = useAppStore.getState();
  const viewed = resolveViewedEntity(state.currentView, {
    note: state.selectedNote,
    paper: state.selectedPaper,
    idea: state.selectedIdea,
  });
  return `${window.location.pathname} ${viewed?.id ?? ""}`;
}

/**
 * Open a related record once its owner-scoped read succeeds. Only the latest
 * request applies, and only while the reader is still where they asked from.
 */
export function useOpenRecord(userId: string | undefined, fromEntityId: string | null) {
  const latest = useRef(0);
  const [attempt, setAttempt] = useState<{ key: string; from: string | null; status: OpenStatus } | null>(null);

  const open = async (key: string, type: "note" | "paper" | "idea", id: string) => {
    if (!userId) return;
    const sequence = ++latest.current;
    const origin = currentTarget();
    const report = (status: OpenStatus) => setAttempt({ key, from: fromEntityId, status });
    // True when a later choice has taken over from this request.
    const superseded = () => {
      if (sequence !== latest.current) return true;
      if (currentTarget() === origin && useAppStore.getState().user?.id === userId) return false;
      setAttempt(null);
      return true;
    };
    report("pending");

    try {
      const { data, error, status } = await selectLibraryItem<Note | Paper | Idea>(`${type}s`, userId, id);
      if (superseded()) return;
      // A denied or missing row is not a connection failure.
      if (error && status !== 401 && status !== 403 && status !== 404) {
        logger.error(`Error opening related ${type}:`, error);
        report("error");
        return;
      }
      if (!data) {
        report("unavailable");
        return;
      }
      setAttempt(null);
      askBeforeLeaving(() => {
        const state = useAppStore.getState();
        if (type === "note") state.setSelectedNote(data as Note);
        else if (type === "paper") state.setSelectedPaper(data as Paper);
        else state.setSelectedIdea(data as Idea);
        navigateToView(`${type}s`, pathForView(`${type}s`, id));
      });
    } catch (error) {
      if (superseded()) return;
      logger.error(`Error opening related ${type}:`, error);
      report("error");
    }
  };

  const statusFor = (key: string): OpenStatus | null =>
    attempt?.key === key && attempt.from === fromEntityId ? attempt.status : null;

  return { open, statusFor };
}
