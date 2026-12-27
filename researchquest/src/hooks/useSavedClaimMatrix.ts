import { useRef, useState } from "react";
import { useAppStore } from "../store/appStore";
import { buildClaimMatrixNote, CLAIM_MATRIX_NOTE_TAG, type MatrixEvidence } from "../utils/claimMatrixNote";
import { attachMatrixNoteSnapshot } from "../utils/claimMatrixNoteSnapshot";
import { NOTE_BODY_MAX_LENGTH, useNotes } from "./useNotes";

type ClaimSnapshot = { text: string; edges: readonly MatrixEvidence[] };

export function useSavedClaimMatrix({ ownerId, topic, claims, linkedPaperIds, blocked, onError, onSaved }: {
  ownerId: string;
  topic: { id: string; name: string };
  claims: readonly ClaimSnapshot[];
  linkedPaperIds: Parameters<typeof buildClaimMatrixNote>[2];
  blocked: boolean;
  onError: (text: string) => void;
  onSaved: () => void;
}) {
  const { createNote, notes, loading: notesLoading } = useNotes(ownerId);
  const inFlight = useRef(false);
  const [saving, setSaving] = useState(false);
  const [savedClaims, setSavedClaims] = useState<readonly ClaimSnapshot[] | null>(null);
  const [savedNoteId, setSavedNoteId] = useState<string | null>(null);
  const savedNotes = notes.filter((note) => note.user_id === ownerId &&
    note.tags?.includes(CLAIM_MATRIX_NOTE_TAG) && note.linked_entity_ids?.includes(topic.id));
  const isSaved = claims === savedClaims;
  const disabled = saving || blocked || isSaved || claims.length === 0;

  async function saveNote() {
    if (inFlight.current || disabled || useAppStore.getState().user?.id !== ownerId) return;
    const snapshot = claims;
    const note = buildClaimMatrixNote(topic, snapshot, linkedPaperIds);
    try {
      note.markdown_body = attachMatrixNoteSnapshot(note.markdown_body, topic, snapshot);
    } catch {
      onError("This matrix is too long for a note. Your draft is still here.");
      return;
    }
    if (note.markdown_body.length > NOTE_BODY_MAX_LENGTH) {
      onError("This matrix is too long for a note. Download the JSON draft to keep every entry.");
      return;
    }
    inFlight.current = true;
    setSaving(true);
    onError("");
    try {
      const created = await createNote(note);
      if (!created || created.user_id !== ownerId) {
        onError("The note could not be saved. Your draft is still here.");
        return;
      }
      setSavedClaims(snapshot);
      setSavedNoteId(created.id);
      onSaved();
    } catch {
      onError("The note could not be saved. Your draft is still here.");
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  return { disabled, isSaved, notesLoading, savedNotes, savedNoteId, saving, saveNote };
}
