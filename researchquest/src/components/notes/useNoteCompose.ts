import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { NOTE_BODY_MAX_LENGTH, NOTE_TITLE_MAX_LENGTH } from "../../hooks/useNotes";
import { readMarkdownFile } from "../../utils/markdownImport";
import { navigateToView } from "../../lib/softNavigation";
import { extractNoteTags } from "../../utils/noteTags";
import type { Note } from "../../types/database";
import type { NoteTemplate } from "../../utils/noteTemplates";
import type { useConfirmDialog } from "../ui/ConfirmDialog";
import { isComposeDirty, newComposeDraft, type NoteComposeDraft } from "./noteCompose";
import { useStoredCompose } from "./useStoredCompose";
import { useAppStore } from "../../store/appStore";
import { captureCreateOwnerLifetime, useCreateOwnerEpoch } from "../../lib/createOwnerLifetime";

interface NoteComposeOptions {
  readonly userId: string | undefined;
  readonly confirm: ReturnType<typeof useConfirmDialog>["confirm"];
  readonly createNote: (input: Partial<Note>) => Promise<Note | null>;
  readonly setSelectedNote: (note: Note | null) => void;
  /** Id of the open note; opening one by link or history ends the draft. */
  readonly selectedNoteId: string | undefined;
  /** Select a note, show the editor and route to its link. */
  readonly openNote: (note: Note) => void;
  /** Return focus to the list after a draft is dropped. */
  readonly onDiscarded: () => void;
}

/**
 * A note written before it exists (#1138). Nothing is stored until the user
 * confirms, so backing out leaves no empty row. Starting text can come from
 * blank, a template or an imported file.
 */
export function useNoteCompose({ userId, confirm, createNote, setSelectedNote, selectedNoteId, openNote, onDiscarded }: NoteComposeOptions) {
  const { draft: compose, parked, current, setCompose, setParked } = useStoredCompose(userId);
  const [isCreating, setIsCreating] = useState(false);
  const observedOwner = useAppStore.getState().user?.id;
  const canCreate = useCreateOwnerEpoch(userId);
  const pendingCreate = useRef<ReturnType<typeof captureCreateOwnerLifetime> | null>(null);
  useEffect(() => () => {
    pendingCreate.current?.dispose();
    pendingCreate.current = null;
  }, []);

  // Opening a note by link or history ends an untouched draft. An edited one
  // is set aside, never silently dropped, and can be resumed.
  useEffect(() => {
    if (!selectedNoteId) return;
    const { draft } = current.current;
    if (draft && isComposeDirty(draft)) setParked(true);
    else if (draft) setCompose(null);
  }, [selectedNoteId, current, setCompose, setParked]);

  const resumeDraft = useCallback(() => {
    setParked(false);
    setSelectedNote(null);
    navigateToView("notes", "/notes");
  }, [setParked, setSelectedNote]);

  // Only edited drafts ask; an untouched one is dropped without a dialog, and
  // without waiting, so the common path stays synchronous.
  const askDiscard = useCallback((message: string, confirmText: string) => {
    const { draft } = current.current;
    if (!draft || !isComposeDirty(draft)) return null;
    return confirm({ title: "Discard draft", message, variant: "warning", confirmText });
  }, [confirm, current]);

  const openCompose = useCallback(async (next: NoteComposeDraft) => {
    const asked = askDiscard(
      "The note you are writing has not been created. Starting another one discards it.",
      "Replace draft",
    );
    if (asked && !(await asked)) return;
    setCompose(next);
    setSelectedNote(null);
    navigateToView("notes", "/notes");
  }, [askDiscard, setCompose, setSelectedNote]);

  const startBlank = useCallback(() => openCompose(newComposeDraft("Blank note")), [openCompose]);
  const startTemplate = useCallback(
    (template: NoteTemplate) => openCompose(newComposeDraft(`${template.label} template`, template.title, template.body)),
    [openCompose],
  );

  const importMarkdown = useCallback(async (file: File) => {
    const result = await readMarkdownFile(file, { maxBody: NOTE_BODY_MAX_LENGTH, maxTitle: NOTE_TITLE_MAX_LENGTH });
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    await openCompose(newComposeDraft(`Imported from ${result.fileName}`, result.title, result.body));
  }, [openCompose]);

  const cancelCompose = useCallback(async () => {
    const asked = askDiscard(
      "This note has not been created. Discarding it loses what you wrote.",
      "Discard draft",
    );
    if (asked && !(await asked)) return;
    setCompose(null);
    onDiscarded();
  }, [askDiscard, onDiscarded, setCompose]);

  /**
   * Drops the draft to open another note. True at once for an untouched
   * draft; otherwise resolves after the user answers.
   */
  const leaveCompose = useCallback((): boolean | Promise<boolean> => {
    // A parked draft is not on screen; opening a note leaves it parked.
    if (current.current.parked) return true;
    const asked = askDiscard(
      "The note you are writing has not been created. Opening another note discards it.",
      "Discard draft",
    );
    if (!asked) {
      setCompose(null);
      return true;
    }
    return asked.then((proceed) => {
      if (proceed) setCompose(null);
      return proceed;
    });
  }, [askDiscard, current, setCompose]);

  const commitCompose = useCallback(async () => {
    if (!canCreate()) return;
    const { draft } = current.current;
    if (!draft || pendingCreate.current?.isCurrent()) return;
    pendingCreate.current?.dispose();
    const lifetime = captureCreateOwnerLifetime(userId, observedOwner, () => {
      if (pendingCreate.current === lifetime) setIsCreating(false);
    });
    if (!lifetime.isCurrent()) { lifetime.dispose(); return; }
    pendingCreate.current = lifetime;
    setIsCreating(true);
    try {
      const note = await createNote({
        title: draft.title,
        markdown_body: draft.body,
        tags: extractNoteTags(draft.body),
      });
      // A failed create keeps the draft open with its text.
      if (note && canCreate() && lifetime.isCurrent() && pendingCreate.current === lifetime && current.current.draft === draft) {
        setCompose(null);
        openNote(note);
      }
    } finally {
      lifetime.dispose();
      if (pendingCreate.current === lifetime) {
        pendingCreate.current = null;
        setIsCreating(false);
      }
    }
  }, [createNote, current, openNote, setCompose, userId, observedOwner, canCreate]);

  return { compose: parked ? null : compose, hasParkedDraft: parked && compose !== null, resumeDraft, setCompose, isCreating, startBlank, startTemplate, importMarkdown, openCompose, cancelCompose, leaveCompose, commitCompose };
}
