import { useRef, useState, useSyncExternalStore } from "react";

import { answerLeaving, leaveQuestion, saveBeforeLeaving, subscribeLeaving } from "../../lib/unsavedText";
import { Button } from "../ui/button";
import { Dialog, DialogActions, DialogContent } from "../ui/Dialog";

/** Asked once, for whatever would take unsaved text away: another row, a link, Back, or closing a dialog. */
export function LeaveDialog() {
  const question = useSyncExternalStore(subscribeLeaving, leaveQuestion);
  const [saving, setSaving] = useState(false);
  const saveButton = useRef<HTMLButtonElement>(null);
  if (!question) return null;

  const save = async () => {
    setSaving(true);
    const stored = await saveBeforeLeaving(question);
    setSaving(false);
    // What could not be saved stays open, with its own message beside it.
    answerLeaving(stored);
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) answerLeaving(false); }}>
      <DialogContent
        role="alertdialog"
        stacked
        busy={saving}
        // Not autoFocus: that comes before the dialog has noted where focus was.
        onOpenAutoFocus={(event) => { event.preventDefault(); saveButton.current?.focus(); }}
        title="Save your changes?"
        description={`Not saved yet: ${question.forms.map(({ label }) => label).join(", ")}.`}
      >
        <DialogActions>
          <Button type="button" variant="ghost" disabled={saving} className="-ml-[min(0.75rem,5vw)] mr-auto" onClick={() => answerLeaving(true)}>Discard</Button>
          <Button type="button" variant="outline" disabled={saving} onClick={() => answerLeaving(false)}>Keep editing</Button>
          <Button ref={saveButton} type="button" disabled={saving} onClick={() => void save()}>{saving ? "Saving…" : "Save"}</Button>
        </DialogActions>
      </DialogContent>
    </Dialog>
  );
}
