import { useEffect, useRef, useState } from "react";
import { useIdeas } from "../../hooks/useIdeas";
import { useNotes } from "../../hooks/useNotes";
import { usePapers } from "../../hooks/usePapers";
import { useTasks } from "../../hooks/useTasks";
import { dropEntry, keepEntry, keptEntries } from "../../lib/keptEntry";
import { saveForms, todayDraftKey, unsavedForms } from "../../lib/unsavedText";
import { isHeldBack, resumeKeptEdits, retrySaves, saveRow, unsettledCount } from "../../lib/rowSaves";
import { IDEAS, NOTES, PAPERS, ROW_TABLES } from "../../lib/rowTables";
import { signOutOfWorkspace } from "../../lib/signOut";
import { clearComposeDraft, clearNoteDraft, readComposeDraft, readNoteDrafts } from "../../utils/noteDraft";
import { persistedNoteTitle } from "../../utils/text";
import { EMPTY_PAPER, manualPaper } from "../entities/AddPaperTabs/manualPaper";
import { EMPTY_EVIDENCE } from "../evidence/keptEvidence";
import { storeEvidence } from "../evidence/storeEvidence";
import { dropPaperEdit, keptPaperEdits, paperUpdates } from "../papers/paperEdit";
import { dropIdeaEdit, EMPTY_IDEA, ideaColumns, keptIdeaEdits } from "../ideas/ideaEdit";
import { loadLearningDraft, saveLearningDraft } from "../tasks/learningHandoff";
import { useAppStore } from "../../store/appStore";
import { Button } from "../ui/button";
import { ConfirmDialog } from "../ui/ConfirmDialog";

interface Unsaved { label: string; save: () => Promise<unknown> }

const named = (kind: string, title: string) => `${kind} “${title.trim() || "Untitled"}”`;
/** The list holds only the most recent ideas, so it can lack the one this is for. */
const evidenceFor = (title: string | undefined) => (title === undefined ? "evidence for an older idea" : named("evidence for", title));

/**
 * Everything this account typed on this device that is not stored. An edit that
 * then waits or clashes is held by the save ledger, which replaces the draft.
 */
function useUnsaved(userId: string) {
  const { createNote } = useNotes(userId);
  const { createTask } = useTasks(userId);
  const { createIdea, updateIdea } = useIdeas(userId);
  const { createPaper } = usePapers(userId);

  return (): Unsaved[] => {
    const drafts = readNoteDrafts(userId).map(([noteId, { title, content, base, token }]) => ({
      label: named("note", title),
      save: async () => {
        const { status } = await saveRow(NOTES, {
          id: noteId, userId,
          changes: { title: persistedNoteTitle(title, content), markdown_body: content },
          base: { title: base.title, markdown_body: base.content },
        });
        if (status === "saved" || isHeldBack("notes", noteId)) clearNoteDraft(userId, noteId, token);
      },
    }));
    const compose = readComposeDraft(userId);
    const today = localStorage.getItem(todayDraftKey(userId));
    const lesson = loadLearningDraft(userId);
    const waiting = unsettledCount(userId);
    return [
      ...unsavedForms(),
      ...drafts,
      ...(compose ? [{
        label: named("new note", compose.draft.title),
        save: async () => {
          const { title, body } = compose.draft;
          if (await createNote({ title: persistedNoteTitle(title, body), markdown_body: body })) {
            clearComposeDraft(userId, compose.token);
          }
        },
      }] : []),
      ...keptIdeaEdits(userId).map(([ideaId, { edit, base }]) => ({
        label: named("idea", edit.title),
        save: async () => {
          const { status } = await saveRow(IDEAS, { id: ideaId, userId, changes: ideaColumns(edit), base: ideaColumns(base) });
          if (status === "saved" || isHeldBack("ideas", ideaId)) dropIdeaEdit(userId, ideaId);
        },
      })),
      ...keptPaperEdits(userId).map((edit) => ({
        label: named("paper", edit.opened.title),
        save: async () => {
          const { id } = edit.opened;
          const { updates, errors } = paperUpdates(edit);
          if (Object.values(errors).some(Boolean)) return;
          const { status } = await saveRow(PAPERS, { id, userId, changes: updates, base: edit.opened });
          if (status === "saved" || isHeldBack("papers", id)) dropPaperEdit(userId, id);
        },
      })),
      ...keptEntries(userId, "idea", EMPTY_IDEA).map((kept) => ({
        label: named("new idea", kept.entry.title),
        save: async () => { if (kept.entry.title.trim() && await createIdea(kept.entry)) dropEntry(kept); },
      })),
      ...keptEntries(userId, "paper", EMPTY_PAPER).map((kept) => ({
        label: named("new paper", kept.entry.title),
        save: async () => {
          const { paper } = manualPaper(kept.entry);
          if (paper && await createPaper(paper)) dropEntry(kept);
        },
      })),
      ...keptEntries(userId, "evidence", EMPTY_EVIDENCE).map(({ key, entry: evidence }) => ({
        label: evidenceFor(evidence.newTitle ?? useAppStore.getState().ideas.find(({ id }) => id === evidence.ideaId)?.title),
        save: async () => {
          const stored = await storeEvidence(evidence, { createIdea, updateIdea });
          if (!stored) return;
          // The idea exists now, so what is missing from it is still to be stored there.
          if (!stored.whole) keepEntry(userId, "evidence", { ...evidence, newTitle: null, ideaId: stored.ideaId, typedOver: null });
          dropEntry({ key });
        },
      })),
      ...(today?.trim() ? [{
        label: named("new task", today),
        save: async () => { if (await createTask({ title: today })) localStorage.removeItem(todayDraftKey(userId)); },
      }] : []),
      ...(lesson ? [{
        label: named("new task", lesson.title),
        save: async () => { if (await createTask(lesson)) saveLearningDraft(userId, null); },
      }] : []),
      ...(waiting > 0 ? [{
        label: waiting === 1 ? "1 change waiting to be saved" : `${waiting} changes waiting to be saved`,
        save: async () => {
          resumeKeptEdits(userId, ROW_TABLES);
          await retrySaves();
        },
      }] : []),
    ];
  };
}

/** Signs out as soon as it is shown, unless that would lose text: then it asks. */
export function SignOut({ userId, onStay, onCloseAutoFocus }: {
  readonly userId: string;
  readonly onStay: () => void;
  readonly onCloseAutoFocus?: (event: Event) => void;
}) {
  const findUnsaved = useUnsaved(userId);
  const [asking, setAsking] = useState<{ labels: string[]; failed: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const started = useRef(false);

  const saveThenLeave = async (items: Unsaved[], failed: boolean) => {
    setBusy(true);
    if (items.length > 0) await saveForms(items, () => unsavedForms().filter(({ autosaves }) => failed || autosaves).length);
    const left = findUnsaved();
    if (left.length === 0) return signOutOfWorkspace(userId);
    setBusy(false);
    setAsking({ labels: left.map(({ label }) => label), failed });
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void saveThenLeave(unsavedForms().filter(({ autosaves }) => autosaves), false);
  });

  if (!asking) return null;
  const what = asking.labels.slice(0, 3).join(", ") + (asking.labels.length > 3 ? ` and ${asking.labels.length - 3} more` : "");
  return (
    <ConfirmDialog
      isOpen
      variant="warning"
      title={asking.failed ? "Some text could not be saved" : "Save before signing out?"}
      message={asking.failed
        ? `Still not saved: ${what}. ${navigator.onLine ? "Stay signed in to sort it out, or sign out without it." : "You're offline. Stay signed in until you reconnect, or sign out without it."}`
        : `Not saved to your account: ${what}. Signing out removes it from this device.`}
      confirmText={asking.failed ? "Try again" : "Save and sign out"}
      cancelText="Stay signed in"
      isLoading={busy}
      onConfirm={() => void saveThenLeave(findUnsaved(), true)}
      onClose={onStay}
      {...(onCloseAutoFocus ? { onCloseAutoFocus } : {})}
      supplementalAction={
        <Button type="button" variant="outline" className="w-full" disabled={busy} onClick={() => { setBusy(true); void signOutOfWorkspace(userId); }}>
          Sign out without saving
        </Button>
      }
    />
  );
}
