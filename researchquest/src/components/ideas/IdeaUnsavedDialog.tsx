import { Button } from "../ui/button";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import type { useIdeaEditGuard } from "./useIdeaEditGuard";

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
