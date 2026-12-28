import { useState } from "react";
import { toast } from "sonner";

import { useNotes } from "../../hooks/useNotes";
import { onAccountChange } from "../../lib/accountState";
import { evidenceBySide, evidenceOf, evidenceSummary } from "../../lib/ideaEvidence";
import { navigateToView, pathForView } from "../../lib/softNavigation";
import { useAppStore } from "../../store/appStore";
import type { Idea } from "../../types/database";
import { CITATION_STYLES, type CitationStyle } from "../../utils/citation";
import { buildIdeaDraft } from "../../utils/ideaDraft";
import { knownSources, loadSources } from "../evidence/linkedSources";
import { Field } from "../ui/Field";
import { FormDialog } from "../ui/FormDialog";
import { Select } from "../ui/input";

/** Most people write in one style, so the next draft starts from it. */
let lastStyle: CitationStyle = "apa";
onAccountChange(() => { lastStyle = "apa"; });

/** What the draft will have to leave open, so that nobody is surprised by it. */
function gaps(idea: Idea): string {
  const { supports, challenges } = evidenceBySide(idea);
  const bare = [...supports, ...challenges].filter(({ rationale, quote }) => !rationale && !quote).length;
  return bare > 0 ? ` ${bare === 1 ? "1 entry has" : `${bare} entries have`} no reason, and the draft marks where it is missing.` : "";
}

/** Turns the evidence of an idea into a note to go on writing in. */
export function IdeaDraftDialog({ idea, onClose }: { idea: Idea; onClose: () => void }) {
  const [style, setStyle] = useState(lastStyle);
  const [busy, setBusy] = useState(false);
  const { createNote } = useNotes(useAppStore((state) => state.user?.id));

  const create = async () => {
    setBusy(true);
    lastStyle = style;
    // A draft without one of its references would look finished and be wrong.
    if (!(await loadSources(evidenceOf(idea)))) {
      setBusy(false);
      toast.error("Some of the papers and notes couldn’t be loaded. Try again when you are connected.");
      return;
    }
    const note = await createNote({ ...buildIdeaDraft(idea, knownSources(), style), tags: ["draft"] });
    setBusy(false);
    if (!note) return;
    onClose();
    useAppStore.getState().setSelectedNote(note);
    navigateToView("notes", pathForView("notes", note.id));
  };

  return (
    <FormDialog
      isOpen
      onClose={onClose}
      title="Draft from evidence"
      description="Starts a note with the case for, the case against, what would change your mind, and the references. It uses only what you recorded."
      onSubmit={(event) => {
        event.preventDefault();
        void create();
      }}
      submitText="Create note"
      isLoading={busy}
    >
      <p>{evidenceSummary(idea)}{gaps(idea)}</p>
      <Field label="Citation style">
        <Select value={style} onChange={(event) => setStyle(event.target.value as CitationStyle)}>
          {Object.entries(CITATION_STYLES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </Select>
      </Field>
    </FormDialog>
  );
}
