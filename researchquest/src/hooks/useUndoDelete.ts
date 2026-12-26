import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";

import { beforeRemoval, focusRecord } from "../lib/recordFocus";

const UNDO_WINDOW_MS = 6000;

/**
 * Shared hook for the "delete with undo" pattern used across TaskManager,
 * PapersView, and NotesView.
 *
 * Usage:
 *   const { handleDeleteWithUndo } = useUndoDelete(
 *     (item) => deleteFn(item.id),
 *     (item) => restoreFn(item),
 *     { entityLabel: "Task" },
 *   );
 *
 * The caller is responsible for looking up the item from state before
 * calling handleDeleteWithUndo(item). This keeps the hook generic and
 * avoids coupling it to any particular store shape.
 */
export function useUndoDelete<T extends { id: string }>(
  deleteFn: (item: T) => Promise<boolean>,
  restoreFn: (item: T) => Promise<unknown | null | false>,
  options?: {
    undoWindowMs?: number;
    entityLabel?: string;
    // A compound restore can partially commit after the original deadline.
    retryFromFailure?: boolean;
  },
): {
  handleDeleteWithUndo: (item: T) => Promise<void>;
  isDeleting: boolean;
} {
  const undoWindowMs = options?.undoWindowMs ?? UNDO_WINDOW_MS;
  const entityLabel = options?.entityLabel ?? "Item";
  const retryFromFailure = options?.retryFromFailure ?? false;

  const isDeletingRef = useRef(false);

  // Keep stable refs to callbacks so the main handler useCallback never
  // needs to depend on them. This prevents the caller's inline adapter
  // functions (e.g. (note) => deleteNote(note.id)) from destabilizing the
  // returned handleDeleteWithUndo reference on every render.
  const deleteFnRef = useRef(deleteFn);
  deleteFnRef.current = deleteFn;
  const restoreFnRef = useRef(restoreFn);
  restoreFnRef.current = restoreFn;

  const [isDeleting, setIsDeleting] = useState(false);

  const handleDeleteWithUndo = useCallback(
    async (item: T) => {
      // Prevent concurrent deletes
      if (isDeletingRef.current) return;
      isDeletingRef.current = true;
      setIsDeleting(true);

      const restore = restoreFnRef.current;
      const settleFocus = beforeRemoval(item.id);
      try {
        const success = await deleteFnRef.current(item);
        if (success && item) {
          settleFocus();
          const expiresAt = Date.now() + undoWindowMs;
          let consumed = false;
          let retryExpiresAt: number | undefined;
          let actionVersion = 0;
          const toastId = `undo-${entityLabel}-${item.id}-${expiresAt}`;
          const show = (label: string, title: string, description?: string, deadline = expiresAt, id = toastId) => {
            const version = ++actionVersion;
            // The window is however long the message stays: it waits while someone is on it.
            let expired = false;
            toast.success(title, {
              id,
              description,
              onAutoClose: () => { expired = true; },
              duration: Math.max(deadline - Date.now(), retryFromFailure ? 1 : 1000),
              action: {
                label,
                onClick: async (event) => {
                  // Sonner otherwise starts closing before the restore reply.
                  if (retryFromFailure) event.preventDefault();
                  if (consumed || version !== actionVersion || expired) return;
                  consumed = true;
                  let restored: unknown;
                  try {
                    restored = await restore(item);
                  } catch {
                    restored = null;
                  }
                  if (restored === null || restored === false) {
                    consumed = false;
                    // One new window from the first failed response, not
                    // another extension on every retry.
                    retryExpiresAt ??= Date.now() + undoWindowMs;
                    const retryDeadline = retryExpiresAt;
                    if (Date.now() < retryDeadline) {
                      // A late reply can arrive while the first toast is already exiting.
                      const retryId = retryFromFailure ? `${toastId}-retry` : id;
                      if (retryId !== id) toast.dismiss(id);
                      show(
                        "Retry Undo",
                        retryFromFailure ? `${entityLabel} restore needs attention` : `${entityLabel} was not restored`,
                        "Try Undo again before the window closes.",
                        retryDeadline,
                        retryId,
                      );
                    }
                    return;
                  }
                  toast.dismiss(id);
                  focusRecord(item.id);
                },
              },
            });
          };
          show("Undo", `${entityLabel} deleted`);
        }
      } finally {
        isDeletingRef.current = false;
        setIsDeleting(false);
      }
    },
    [undoWindowMs, entityLabel, retryFromFailure],
  );

  return { handleDeleteWithUndo, isDeleting };
}
