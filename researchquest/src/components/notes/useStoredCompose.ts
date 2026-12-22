import { useCallback, useEffect, useRef, useState } from "react";
import { clearComposeDraft, readComposeDraft, writeComposeDraft } from "../../utils/noteDraft";
import { isComposeDirty, type NoteComposeDraft } from "./noteCompose";

interface Held {
  readonly owner: string | undefined;
  readonly draft: NoteComposeDraft | null;
  /** Left over from an earlier visit, or set aside: offered, not shown. */
  readonly parked: boolean;
}

/**
 * The new-note draft, mirrored per account into local storage once edited, so
 * it survives a reload or crash. It is removed when the note is created or the
 * draft is discarded. Like other note drafts it is kept through sign-out, and
 * only its owner is ever offered it.
 */
export function useStoredCompose(userId: string | undefined) {
  const token = useRef<string | null>(null);
  const restore = useCallback((): Held => {
    const stored = userId ? readComposeDraft(userId) : null;
    token.current = stored?.token ?? null;
    return { owner: userId, draft: stored?.draft ?? null, parked: stored !== null };
  }, [userId]);
  const [held, setHeld] = useState(restore);
  const [unstored, setUnstored] = useState(false);
  if (held.owner !== userId) setHeld(restore());
  // Never expose one account's text to the next, even for one render.
  const own = held.owner === userId;
  const draft = own ? held.draft : null;
  const parked = own && held.parked;
  const current = useRef({ draft, parked });
  current.current = { draft, parked };

  const setCompose = useCallback((next: NoteComposeDraft | null) => {
    current.current = { draft: next, parked: false };
    setHeld({ owner: userId, draft: next, parked: false });
    let failed = false;
    if (userId && next && isComposeDirty(next)) {
      const written = writeComposeDraft(userId, next);
      failed = written === null;
      // After a failed write the older copy is still ours to clear.
      token.current = written ?? token.current;
    } else if (userId) {
      clearComposeDraft(userId, token.current);
    }
    setUnstored(failed);
  }, [userId]);

  const setParked = useCallback((value: boolean) => {
    current.current = { ...current.current, parked: value };
    setHeld((previous) => ({ ...previous, parked: value }));
  }, []);

  // Only a draft the browser would not store needs a warning before leaving.
  useEffect(() => {
    if (!unstored) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unstored]);

  return { draft, parked, current, setCompose, setParked };
}
