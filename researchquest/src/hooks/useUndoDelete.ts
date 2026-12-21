import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";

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
  },
): {
  handleDeleteWithUndo: (item: T) => Promise<void>;
  isDeleting: boolean;
} {
  const undoWindowMs = options?.undoWindowMs ?? UNDO_WINDOW_MS;
  const entityLabel = options?.entityLabel ?? "Item";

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
      try {
        const success = await deleteFnRef.current(item);
        if (success && item) {
          const expiresAt = Date.now() + undoWindowMs;
          let consumed = false;
          const toastId = `undo-${entityLabel}-${item.id}-${expiresAt}`;
          const show = (label: string, title: string, description: string) =>
            toast.success(title, {
              id: toastId,
              description,
              duration: Math.max(expiresAt - Date.now(), 1000),
              action: {
                label,
                onClick: async () => {
                  if (consumed || Date.now() >= expiresAt) return;
                  consumed = true;
                  let restored: unknown;
                  try {
                    restored = await restore(item);
                  } catch {
                    restored = null;
                  }
                  if (restored === null || restored === false) {
                    // The restore was not confirmed: keep Undo available as
                    // "Retry Undo" for the rest of this deletion's window.
                    consumed = false;
                    if (Date.now() < expiresAt) {
                      show(
                        "Retry Undo",
                        `${entityLabel} was not restored`,
                        "Try Undo again before the window closes.",
                      );
                    }
                    return;
                  }
                  toast.dismiss(toastId);
                },
              },
            });
          show(
            "Undo",
            `${entityLabel} deleted`,
            `Undo within ${undoWindowMs / 1000} seconds to restore it.`,
          );
        }
      } finally {
        isDeletingRef.current = false;
        setIsDeleting(false);
      }
    },
    [undoWindowMs, entityLabel],
  );

  return { handleDeleteWithUndo, isDeleting };
}
