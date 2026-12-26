import { useCallback, useRef, useState } from "react";
import type { RefObject } from "react";
import { toast } from "sonner";
import { NOTE_BODY_MAX_LENGTH } from "../../../hooks/useNotes";
import { useAppStore } from "../../../store/appStore";
import { clearNoteDraft } from "../../../utils/noteDraft";
import { mergeNoteTags } from "../../../utils/noteTags";
import { persistedNoteTitle } from "../../../utils/text";
import type { Note } from "../../../types/database";
import type { SaveState } from "./useMarkdownEditor";

interface NoteSaveOptions {
  readonly content: string;
  readonly title: string;
  readonly selectedNote: Note | null;
  readonly userId: string | undefined;
  readonly draftToken?: RefObject<string | null>;
  readonly updateNote: (noteId: string, updates: Partial<Note>) => Promise<boolean>;
  readonly pendingClips: RefObject<Array<{ noteId: string; paperId: string; clip: string }>>;
  readonly setSaveState: (saveState: SaveState) => void;
  readonly setContent: (content: string) => void;
  readonly setTitle: (title: string) => void;
  readonly createNote: (input: Partial<Note>) => Promise<Note | null>;
}

/** The persisted note as another tab or device left it. */
export interface RemoteNote {
  readonly markdown_body: string;
  readonly title: string;
}

export type ConflictChoice = "remote" | "local" | "copy";

interface NoteText { readonly content: string; readonly title: string }

/** The list row follows other devices; the open note keeps the links it was opened with. */
const storedNote = (noteId: string, note: Note | null) =>
  useAppStore.getState().notes.find((entry) => entry.id === noteId) ?? note;

function clipPaperLinks(noteId: string, note: Note | null, paperIds: string[]) {
  const previous = storedNote(noteId, note)?.linked_entity_ids ?? [];
  const next = [...new Set([...previous, ...paperIds])];
  return next.length > previous.length ? next : undefined;
}

/** Tags to store: the body's hashtags plus tags assigned outside the body. */
function tagsAfterEdit(noteId: string, note: Note | null, body: string): string[] {
  const stored = storedNote(noteId, note);
  return mergeNoteTags(stored?.tags, stored?.markdown_body, body);
}

/** True when a draft would persist the same body and title as `text`. */
function isSameText(draft: { content: string; title: string }, text: NoteText): boolean {
  return draft.content === text.content && persistedNoteTitle(draft.title, draft.content) === text.title;
}

/**
 * The stored note follows realtime/list sync, so it matches the text this
 * editor started from or last wrote unless another tab or device saved since.
 */
function foreignRevision(noteId: string, known: ReadonlyArray<NoteText | null>, draft: NoteText): RemoteNote | null {
  const stored = useAppStore.getState().notes.find((entry) => entry.id === noteId);
  if (!stored) return null;
  const remote = { markdown_body: stored.markdown_body ?? "", title: stored.title ?? "" };
  const matches = (entry: NoteText | null) => entry?.content === remote.markdown_body && entry.title === remote.title;
  return known.some(matches) || matches(draft) ? null : remote;
}

export function useNoteSave({ content, title, selectedNote, userId, draftToken, updateNote, setSaveState, pendingClips, setContent, setTitle, createNote }: NoteSaveOptions) {
  const selectedNoteId = selectedNote?.id;
  const draftRef = useRef({ content, title, selectedNote });
  draftRef.current = { content, title, selectedNote };
  // The persisted text this draft started from. A stored text that is neither
  // this nor the last text written means another tab or device saved (#1000).
  const baseRef = useRef({ content: selectedNote?.markdown_body ?? "", title: selectedNote?.title ?? "" });
  const [conflict, setConflictState] = useState<RemoteNote | null>(null);
  const conflictRef = useRef<RemoteNote | null>(null);
  const setConflict = useCallback((remote: RemoteNote | null) => {
    conflictRef.current = remote;
    setConflictState(remote);
  }, []);
  // Writes run one at a time so a late acknowledgment can never mark an
  // older revision as the newest (#999).
  const sentRef = useRef<{ content: string; title: string } | null>(null);
  const inFlight = useRef(false);
  const queued = useRef(false);
  const resolving = useRef(false);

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
      const { content: draftContent, title: draftTitle, selectedNote: note } = draftRef.current;
      const title = persistedNoteTitle(draftTitle, draftContent);
      const remote = foreignRevision(noteId, [baseRef.current, sentRef.current], { content: draftContent, title });
      if (remote) {
        setConflict(remote);
        if (isCurrent()) setSaveState("error");
        return false;
      }
      sentRef.current = { content: draftContent, title };

      // Clip source fragments, code and URL fragments are not note tags.
      // Tags with no marker in the stored body were assigned explicitly and
      // survive body edits (#1133).
      const updates: Partial<Note> = {
        markdown_body: draftContent,
        tags: tagsAfterEdit(noteId, note, draftContent),
        title,
      };

      // Persist the clip and its paper relation in one note update. A failed
      // save leaves both pending; undoing an unsaved clip adds no relation.
      const clips = pendingClips.current.filter(entry => entry.noteId === noteId && draftContent.includes(entry.clip));
      const linked = clips.length ? clipPaperLinks(noteId, note, clips.map(entry => entry.paperId)) : undefined;
      if (linked) updates.linked_entity_ids = linked;
      const token = draftToken?.current ?? null;
      const didSave = await updateNote(noteId, updates);
      if (didSave) {
        pendingClips.current = pendingClips.current.filter(entry => !clips.includes(entry));
        baseRef.current = { content: draftContent, title };
      }
      // Saved only when no newer text was typed while this write was pending.
      const isLatest = isSameText(draftRef.current, { content: draftContent, title });
      if (didSave && isLatest) clearNoteDraft(userId, noteId, token);
      if (isCurrent() && (!didSave || isLatest)) setSaveState(didSave ? "saved" : "error");
      return didSave;
    } catch {
      if (isCurrent()) setSaveState("error");
      return false;
    }
  }, [selectedNoteId, userId, draftToken, updateNote, setSaveState, pendingClips, setConflict]);

  const saveNote = useCallback(async () => {
    if (!selectedNoteId || !userId || conflictRef.current) return;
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
      } while (ok && queued.current && !conflictRef.current);
    } finally {
      inFlight.current = false;
    }
  }, [selectedNoteId, userId, saveOnce]);

  const resolveConflict = useCallback(async (choice: ConflictChoice) => {
    const remote = conflictRef.current;
    if (!remote || !selectedNoteId || !userId || resolving.current) return;
    const { content: localContent, title: localTitle } = draftRef.current;
    const token = draftToken?.current ?? null;
    resolving.current = true;
    try {
      if (choice === "copy") {
        const copy = await createNote({ title: `${persistedNoteTitle(localTitle, localContent) || "Untitled"} (conflict copy)`.slice(0, 255), markdown_body: localContent });
        if (!copy) return;
      }
      const store = useAppStore.getState();
      if (store.user?.id !== userId || store.selectedNote?.id !== selectedNoteId) return;
      if (choice === "local") {
        baseRef.current = { content: remote.markdown_body, title: remote.title };
        setConflict(null);
        void saveNote();
        return;
      }
      // Copying can outlast a realtime update. Never write the captured
      // conflict snapshot back into the original note's list or editor.
      const latest = store.notes.find((note) => note.id === selectedNoteId);
      if (!latest) return;
      const latestText = { markdown_body: latest.markdown_body ?? "", title: latest.title ?? "" };
      const localChanged = draftRef.current.content !== localContent || draftRef.current.title !== localTitle;
      const remoteChanged = latestText.markdown_body !== remote.markdown_body || latestText.title !== remote.title;
      store.setSelectedNote(latest);
      if (localChanged && remoteChanged) {
        setConflict(latestText);
        return;
      }
      baseRef.current = { content: latestText.markdown_body, title: latestText.title };
      setConflict(null);
      if (!localChanged) {
        clearNoteDraft(userId, selectedNoteId, token);
        setContent(latestText.markdown_body);
        setTitle(latestText.title);
        setSaveState("saved");
      }
    } finally {
      resolving.current = false;
    }
  }, [selectedNoteId, userId, draftToken, createNote, saveNote, setContent, setTitle, setSaveState, setConflict]);

  return { saveNote, conflict, resolveConflict };
}
