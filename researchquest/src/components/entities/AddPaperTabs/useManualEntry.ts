import { useEffect, useState } from "react";

import { useStillOpen } from "../../../hooks/useStillOpen";
import { dropEntry, keepEntry, keptEntries } from "../../../lib/keptEntry";
import { useUnsavedForm } from "../../../lib/unsavedText";
import { useAppStore } from "../../../store/appStore";
import type { Paper, PaperDraft } from "../../../types/database";
import { findLikelyDuplicate } from "../../../utils/paperUtils";
import { EMPTY_PAPER, manualPaper, type ManualDraft, type ManualErrors, type ManualField } from "./manualPaper";

export type { ManualField } from "./manualPaper";

/** A paper typed in by hand. Held above the tab, so it survives a look at another one. */
export function useManualEntry({ initial, onAdd, onAdded }: {
  initial: Partial<ManualDraft>;
  onAdd: (draft: PaperDraft) => Promise<Paper | null>;
  onAdded: (paper: Paper) => void;
}) {
  const userId = useAppStore((state) => state.user?.id);
  // A paper sent here from another app comes first; the kept one waits for the next time.
  const [kept] = useState(() => (Object.values(initial).some(Boolean) ? undefined : keptEntries(userId, "paper", EMPTY_PAPER)[0]));
  const [draft, setDraft] = useState(kept?.entry ?? { ...EMPTY_PAPER, ...initial });
  const [typed, setTyped] = useState(kept !== undefined);
  const [errors, setErrors] = useState<ManualErrors>({});
  const [saving, setSaving] = useState(false);
  const open = useStillOpen();
  // A likely duplicate of the form as submitted; editing a field drops it.
  const [match, setMatch] = useState<Paper | null>(null);
  // From here on the form holds it.
  useEffect(() => { if (kept) dropEntry(kept); }, [kept]);

  const set = (field: ManualField, value: string) => {
    setDraft((current) => ({ ...current, [field]: value }));
    setTyped(true);
    setMatch(null);
    // Unchanged errors stay the same object: a new one moves focus to its field.
    setErrors((current) => (current[field] || current.submit ? { ...current, [field]: undefined, submit: undefined } : current));
  };

  /** False while the paper is still only in the form. */
  const submit = async (confirmed = false): Promise<boolean> => {
    const { paper, problem } = manualPaper(draft);
    setErrors(problem ?? {});
    if (!paper) return false;
    const duplicate = confirmed ? null : findLikelyDuplicate(paper, useAppStore.getState().papers);
    setMatch(duplicate ?? null);
    if (duplicate) return false;

    setSaving(true);
    try {
      const created = await onAdd(paper);
      if (!created) return false;
      if (!open.current) return true;
      setDraft(EMPTY_PAPER);
      setTyped(false);
      release();
      onAdded(created);
      return true;
    } catch {
      setErrors({ submit: "Failed to add paper." });
      return false;
    } finally {
      setSaving(false);
    }
  };

  const title = draft.title.trim();
  const release = useUnsavedForm(typed && Object.values(draft).some((value) => value.trim())
    ? { label: title ? `new paper “${title}”` : "new paper", save: () => submit(), putAway: () => keepEntry(userId, "paper", draft) }
    : null);

  return { draft, set, errors, clearErrors: () => setErrors({}), saving, match, submit };
}

export type ManualEntry = ReturnType<typeof useManualEntry>;
