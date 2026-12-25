import { useCallback, useLayoutEffect, useRef } from "react";
import { toast } from "sonner";
import { NOTE_BODY_MAX_LENGTH } from "../../hooks/useNotes";
import { useAppStore } from "../../store/appStore";
import { prepareNoteDigest } from "./noteDigest";
import type { NoteComposeDraft } from "./noteCompose";

export function usePrepareNoteDigest(
  userId: string | undefined, isCreating: boolean,
  openCompose: (draft: NoteComposeDraft, isCurrent?: () => boolean) => Promise<void>,
) {
  const digestPending = useRef(false);
  const digestUnsubscribe = useRef<(() => void) | null>(null);
  const viewAlive = useRef(false);
  useLayoutEffect(() => {
    viewAlive.current = true;
    return () => {
      viewAlive.current = false;
      digestUnsubscribe.current?.();
      digestUnsubscribe.current = null;
    };
  }, []);
  return useCallback(async (ids: readonly string[]) => {
    if (digestPending.current || isCreating) return;
    const initial = useAppStore.getState();
    if (initial.user?.id !== userId) return;
    const result = prepareNoteDigest(initial.notes, ids, userId, NOTE_BODY_MAX_LENGTH);
    if (!result.ok) { toast.error(result.error); return; }
    digestPending.current = true;
    // A→B→A while a replace-draft confirmation is open invalidates the action too.
    let ownerChanged = false;
    const unsubscribe = useAppStore.subscribe((next, previous) => {
      if (next.user?.id !== previous.user?.id) ownerChanged = true;
    });
    digestUnsubscribe.current = unsubscribe;
    try {
      await openCompose(result.draft, () => {
        const state = useAppStore.getState();
        if (!viewAlive.current || ownerChanged || state.user?.id !== userId) return false;
        const fresh = prepareNoteDigest(state.notes, ids, userId, NOTE_BODY_MAX_LENGTH);
        if (!fresh.ok || fresh.draft.body !== result.draft.body) {
          toast.error("A selected note changed. Review the selection and prepare the digest again.");
          return false;
        }
        return true;
      });
    } finally {
      unsubscribe();
      digestUnsubscribe.current = null;
      digestPending.current = false;
    }
  }, [isCreating, openCompose, userId]);

}
