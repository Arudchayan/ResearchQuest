import { useEffect, useRef, useState } from "react";
import { useAppStore } from "../store/appStore";
import { buildClaimMatrixNote, CLAIM_MATRIX_NOTE_TAG, type MatrixEvidence } from "../utils/claimMatrixNote";
import { attachMatrixNoteSnapshot } from "../utils/claimMatrixNoteSnapshot";
import { NOTE_BODY_MAX_LENGTH, useNotes } from "./useNotes";

type ClaimSnapshot = { text: string; edges: readonly MatrixEvidence[] };

export function useSavedClaimMatrix({ ownerId, topic, claims, linkedPaperIds, blocked, onError, onSaved, onLink }: {
  ownerId: string;
  topic: { id: string; name: string };
  claims: readonly ClaimSnapshot[];
  linkedPaperIds: Parameters<typeof buildClaimMatrixNote>[2];
  blocked: boolean;
  onError: (text: string) => void;
  onSaved: () => void;
  onLink?: (noteId: string, stillCurrent: () => boolean) => Promise<boolean>;
}) {
  const { createNote, notes, loading: notesLoading } = useNotes(ownerId);
  const inFlight = useRef(false);
  const [saving, setSaving] = useState(false);
  const [savedClaims, setSavedClaims] = useState<readonly ClaimSnapshot[] | null>(null);
  const [savedNoteId, setSavedNoteId] = useState<string | null>(null);
  const [linkState, setLinkState] = useState<"unlinked" | "linking" | "linked" | "error">("unlinked");
  const linkFlight = useRef(false);
  const receiptRef = useRef<string | null>(null);
  const linkedReceipt = useRef<string | null>(null);
  const retired = useRef(false);
  const generation = useRef(0);
  const scope = JSON.stringify([ownerId, topic.id]);
  const scopeRef = useRef(scope);
  scopeRef.current = scope;

  function matchesScope(state: ReturnType<typeof useAppStore.getState>) {
    return state.user?.id === ownerId && state.selectedTopic?.id === topic.id && state.selectedTopic.user_id === ownerId;
  }

  const unsubscribe = useRef<(() => void) | null>(null);
  useEffect(() => {
    retired.current = false;
    setSavedNoteId(null);
    setSavedClaims(null);
    setLinkState("unlinked");
    setSaving(false);
    return () => {
      retired.current = true;
      generation.current++;
      receiptRef.current = null;
      linkedReceipt.current = null;
      unsubscribe.current?.();
      unsubscribe.current = null;
    };
  }, [ownerId, topic.id]);

  function watchScope() {
    unsubscribe.current ??= useAppStore.subscribe(state => {
      if (!retired.current && !matchesScope(state)) {
        // A round trip is not permission for an old async completion to
        // reappear. The actual topic matrix remounts on owner/topic change.
        retired.current = true;
        generation.current++;
        receiptRef.current = null;
        linkedReceipt.current = null;
        setSavedNoteId(null);
      }
    });
  }

  function current(request: number) {
    return !retired.current && generation.current === request && scopeRef.current === scope
      && matchesScope(useAppStore.getState());
  }
  const savedNotes = current(generation.current) ? notes.filter((note) => note.user_id === ownerId &&
    note.tags?.includes(CLAIM_MATRIX_NOTE_TAG) && note.linked_entity_ids?.includes(topic.id)) : [];
  const disabled = !current(generation.current) || saving || linkState === "linking" || blocked || claims === savedClaims || claims.length === 0;

  async function saveNote() {
    if (inFlight.current || linkFlight.current || disabled || !current(generation.current)) return;
    const request = generation.current;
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
    watchScope();
    inFlight.current = true;
    setSaving(true);
    onError("");
    try {
      const created = await createNote(note);
      if (!current(request)) return;
      if (!created || created.user_id !== ownerId) {
        onError("The note could not be saved. Your draft is still here.");
        return;
      }
      setSavedClaims(snapshot);
      receiptRef.current = created.id;
      linkedReceipt.current = null;
      setSavedNoteId(created.id);
      setLinkState("unlinked");
      onSaved();
    } catch {
      if (current(request)) onError("The note could not be saved. Your draft is still here.");
    } finally {
      inFlight.current = false;
      if (current(request)) setSaving(false);
    }
  }

  async function linkSavedNote() {
    const id = receiptRef.current;
    const request = generation.current;
    if (!onLink || !id || id !== savedNoteId || inFlight.current || linkFlight.current || linkedReceipt.current === id || !current(request)) return;
    const stillCurrent = () => current(request) && receiptRef.current === id;
    linkFlight.current = true;
    setLinkState("linking");
    try {
      const attached = await onLink(id, stillCurrent);
      if (stillCurrent()) {
        if (attached) linkedReceipt.current = id;
        setLinkState(attached ? "linked" : "error");
      }
    } catch {
      if (stillCurrent()) setLinkState("error");
    } finally {
      linkFlight.current = false;
    }
  }

  return { disabled, notesLoading, savedNotes, savedNoteId, saving, saveNote, linkState, linkSavedNote };
}
