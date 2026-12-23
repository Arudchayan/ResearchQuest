import { useState } from "react";
import type { Idea } from "../../types/database";
import { Button } from "../ui/button";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { dropIdeaEdit, heldIdeaEdit, ideaEditKey, openIdeaEditor } from "./ideaEditGuard";

/** Asks before the board closes, or swaps, an idea with unsaved edits. */
export function useIdeaEditGuard(
  userId: string | undefined,
  selected: Idea | null,
  setSelected: (idea: Idea | null) => void,
) {
  const [pending, setPending] = useState<{ next: Idea | null } | null>(null);
  const key = selected ? ideaEditKey(userId, selected.id) : "";
  return {
    pending,
    select: (next: Idea | null) => {
      if (next?.id !== selected?.id && heldIdeaEdit(key)) setPending({ next });
      else setSelected(next);
    },
    stay: () => setPending(null),
    discard: () => {
      dropIdeaEdit(key);
      setSelected(pending?.next ?? null);
      setPending(null);
    },
    save: async () => {
      setPending(null);
      // Invalid or unconfirmed edits stay open, with the reason shown there.
      if (await openIdeaEditor.save()) setSelected(pending?.next ?? null);
    },
  };
}

export function IdeaUnsavedDialog({ guard }: { guard: ReturnType<typeof useIdeaEditGuard> }) {
  return (
    <ConfirmDialog
      isOpen={guard.pending !== null}
      onClose={guard.stay}
      onConfirm={guard.discard}
      title="Unsaved changes"
      message="This idea has edits that are not saved."
      confirmText="Discard"
      cancelText="Stay"
      variant="warning"
      supplementalAction={
        <Button type="button" className="w-full" onClick={() => void guard.save()}>
          Save and continue
        </Button>
      }
    />
  );
}
