import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import type { RefObject } from "react";
import { toast } from "sonner";
import { NOTE_BODY_MAX_LENGTH, type useNotes } from "../../../hooks/useNotes";
import { openClash, saveState, subscribeSaves } from "../../../lib/rowSaves";
import { navigateToView } from "../../../lib/softNavigation";
import { useAppStore } from "../../../store/appStore";
import { clearNoteDraft, type NoteText } from "../../../utils/noteDraft";
import { persistedNoteTitle } from "../../../utils/text";
import type { Note } from "../../../types/database";
import type { SaveState } from "./useMarkdownEditor";

export interface NoteSaveOptions {
  readonly content: string;
  readonly title: string;
  readonly selectedNote: Note | null;
  readonly userId: string | undefined;
  /** The stored text this editor started from, or last stored. */
  readonly baseRef: RefObject<NoteText>;
  readonly draftToken?: RefObject<string | null>;
  readonly saveNote: ReturnType<typeof useNotes>["saveNote"];
  readonly pendingClips: RefObject<Array<{ noteId: string; paperId: string; clip: string }>>;
  readonly setSaveState: (saveState: SaveState) => void;
  readonly setContent: (content: string) => void;
  readonly setTitle: (title: string) => void;
  readonly createNote: (input: Partial<Note>) => Promise<Note | null>;
}

export type ConflictChoice = "remote" | "local" | "copy";

const textOf = (note: Partial<Note> | null | undefined): NoteText => ({
  content: note?.markdown_body ?? "", title: note?.title ?? "",
});

/**
 * The text to show and to compare with next, after `sent` was merged into the
 * stored note. A field left alone here may have been changed elsewhere; it is
 * shown unless something was typed in it meanwhile.
 */
function afterSave(stored: NoteText, sent: NoteText, base: NoteText, now: NoteText) {
  const pickText = (field: keyof NoteText) => {
    const adopt = stored[field] !== sent[field] && now[field] === sent[field];
    return { adopt, base: adopt || stored[field] === sent[field] ? stored[field] : base[field] };
  };
  const [content, title] = [pickText("content"), pickText("title")];
  return { content, title, base: { content: content.base, title: title.base } };
}

/** The list row follows other devices; the open note keeps the links it was opened with. */
const storedNote = (noteId: string, note: Note | null) =>
  useAppStore.getState().notes.find((entry) => entry.id === noteId) ?? note;

function clipPaperLinks(noteId: string, note: Note | null, paperIds: string[]) {
  const previous = storedNote(noteId, note)?.linked_entity_ids ?? [];
  const next = [...new Set([...previous, ...paperIds])];
  return next.length > previous.length ? next : undefined;
}

/** The versions to choose between when this note was also changed elsewhere. */
export function useNoteClash(noteId: string | undefined) {
  const clash = useSyncExternalStore(subscribeSaves, () => openClash("notes", noteId));
  return clash?.reason === "changed" ? clash : undefined;
}

export const useIsNoteWaiting = (noteId: string | undefined) =>
  useSyncExternalStore(subscribeSaves, () => saveState("notes", noteId) === "waiting");

export function useNoteSave({ content, title, selectedNote, userId, baseRef, draftToken, saveNote: storeNote, setSaveState, pendingClips, setContent, setTitle, createNote }: NoteSaveOptions) {
  const selectedNoteId = selectedNote?.id;
  const draftRef = useRef({ content, title, selectedNote });
  draftRef.current = { content, title, selectedNote };
  const clash = useNoteClash(selectedNoteId);
  // Writes run one at a time so a late acknowledgment can never mark an
  // older revision as the newest (#999).
  const inFlight = useRef(false);
  const queued = useRef(false);
  const resolving = useRef(false);
  /** The text moved to a new note, because this one was deleted elsewhere. */
  const moved = useRef(false);

  // An edit kept from an earlier visit can clash before or after this editor
  // opened on the stored text. Show that edit, unless something was typed since.
  const seenClash = useRef<typeof clash>(undefined);
  useEffect(() => {
    if (clash === seenClash.current) return;
    seenClash.current = clash;
    const typed = draftRef.current;
    const stored = textOf(clash?.theirs);
    if (!clash || typed.content !== stored.content ||
      persistedNoteTitle(typed.title, typed.content) !== persistedNoteTitle(stored.title, stored.content)) return;
    const kept = textOf({ ...clash.theirs, ...clash.mine });
    setContent(kept.content);
    setTitle(kept.title);
  }, [clash, setContent, setTitle]);

  const keepText = useCallback(async () => {
    const { content: markdown_body, title: typedTitle } = draftRef.current;
    const copy = await createNote({ title: persistedNoteTitle(typedTitle, markdown_body) || "Untitled", markdown_body });
    if (!copy) return;
    moved.current = true;
    if (userId && selectedNoteId) clearNoteDraft(userId, selectedNoteId, draftToken?.current ?? null);
    if (useAppStore.getState().selectedNote?.id !== selectedNoteId) return;
    useAppStore.getState().setSelectedNote(copy);
    navigateToView("notes", `/notes/${copy.id}`);
  }, [createNote, userId, selectedNoteId, draftToken]);

  const saveOnce = useCallback(async (): Promise<boolean> => {
    if (!selectedNoteId || !userId) return false;
    const noteId = selectedNoteId;
    const isCurrent = () => useAppStore.getState().selectedNote?.id === noteId;

    if (draftRef.current.content.length > NOTE_BODY_MAX_LENGTH) {
      toast.error(`Note content exceeds ${NOTE_BODY_MAX_LENGTH.toLocaleString()} characters`);
      setSaveState("error");
      return false;
    }

    setSaveState("saving");
    try {
      const { content: sentContent, title: draftTitle, selectedNote: note } = draftRef.current;
      const sent: NoteText = { content: sentContent, title: persistedNoteTitle(draftTitle, sentContent) };
      const base = baseRef.current;

      // Persist the clip and its paper relation in one note update. A failed
      // save leaves both pending; undoing an unsaved clip adds no relation.
      const clips = pendingClips.current.filter(entry => entry.noteId === noteId && sentContent.includes(entry.clip));
      const linked = clips.length ? clipPaperLinks(noteId, note, clips.map(entry => entry.paperId)) : undefined;
      const token = draftToken?.current ?? null;
      const outcome = await storeNote(
        noteId,
        { markdown_body: sentContent, title: sent.title, ...(linked ? { linked_entity_ids: linked } : {}) },
        { keepText: () => void keepText() },
        { markdown_body: base.content, title: base.title },
      );
      const { status } = outcome;
      // Stored, or in the hands of the save path, which keeps it and says so.
      const taken = status === "saved" || status === "waiting" || status === "conflict";
      if (taken) pendingClips.current = pendingClips.current.filter(entry => !clips.includes(entry));

      const now: NoteText = {
        content: draftRef.current.content,
        title: persistedNoteTitle(draftRef.current.title, draftRef.current.content),
      };
      const isLatest = now.content === sentContent && now.title === sent.title;
      if (status === "saved") {
        const after = afterSave(textOf(outcome.row), sent, base, now);
        baseRef.current = after.base;
        if (isCurrent() && after.content.adopt) setContent(after.base.content);
        if (isCurrent() && after.title.adopt) setTitle(after.base.title);
      } else if (status === "waiting") baseRef.current = sent;
      if (taken && isLatest) clearNoteDraft(userId, noteId, token);
      if (isCurrent() && (!taken || isLatest)) setSaveState(taken ? "saved" : "error");
      return status === "saved" || status === "waiting";
    } catch {
      if (isCurrent()) setSaveState("error");
      return false;
    }
  }, [selectedNoteId, userId, baseRef, draftToken, storeNote, keepText, setSaveState, setContent, setTitle, pendingClips]);

  const saveNote = useCallback(async () => {
    if (!selectedNoteId || !userId || moved.current || openClash("notes", selectedNoteId)?.reason === "changed") return;
    if (inFlight.current) {
      queued.current = true;
      return;
    }
    inFlight.current = true;
    try {
      let ok: boolean;
      do {
        queued.current = false;
        ok = await saveOnce();
      } while (ok && queued.current);
    } finally {
      inFlight.current = false;
    }
  }, [selectedNoteId, userId, saveOnce]);

  const resolveConflict = useCallback(async (choice: ConflictChoice) => {
    if (!clash || !selectedNoteId || !userId || resolving.current) return;
    const { content: localContent, title: localTitle } = draftRef.current;
    const token = draftToken?.current ?? null;
    resolving.current = true;
    try {
      if (choice === "copy") {
        const copy = await createNote({ title: `${persistedNoteTitle(localTitle, localContent) || "Untitled"} (conflict copy)`.slice(0, 255), markdown_body: localContent });
        if (!copy) return;
      }
      const { user, notes, selectedNote: open, setSelectedNote } = useAppStore.getState();
      if (user?.id !== userId || open?.id !== selectedNoteId || openClash("notes", selectedNoteId) !== clash) return;
      if (choice === "local") {
        // Written over the version shown in the notice, not one that came after.
        baseRef.current = textOf({ ...clash.theirs, ...clash.mine });
        setSaveState("saving");
        const { status } = await clash.keepMine();
        if (status !== "saved" && status !== "waiting") baseRef.current = textOf(clash.theirs);
        // Anything typed since the clash is newer still.
        await saveNote();
        return;
      }
      // Copying can outlast an update from elsewhere, so read the note again.
      const latest = notes.find((note) => note.id === selectedNoteId) ?? (clash.theirs as unknown as Note);
      const typedSince = draftRef.current.content !== localContent || draftRef.current.title !== localTitle;
      clash.discard();
      if (typedSince) {
        baseRef.current = textOf(clash.theirs);
        return;
      }
      clearNoteDraft(userId, selectedNoteId, token);
      const text = textOf(latest);
      baseRef.current = text;
      setSelectedNote(latest);
      setContent(text.content);
      setTitle(text.title);
      setSaveState("saved");
    } finally {
      resolving.current = false;
    }
  }, [clash, selectedNoteId, userId, baseRef, draftToken, createNote, saveNote, setContent, setTitle, setSaveState]);

  return { saveNote, conflict: clash, resolveConflict };
}
