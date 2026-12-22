/** An unsaved note being written. Nothing is stored until it is created. */
export interface NoteComposeDraft {
  /** Short description of where the starting text came from. */
  readonly origin: string;
  readonly title: string;
  readonly body: string;
  /** Starting values, to tell whether the user changed anything. */
  readonly baseTitle: string;
  readonly baseBody: string;
}

export function newComposeDraft(origin: string, title = "", body = ""): NoteComposeDraft {
  return { origin, title, body, baseTitle: title, baseBody: body };
}

export function isComposeDirty(draft: NoteComposeDraft): boolean {
  return draft.title !== draft.baseTitle || draft.body !== draft.baseBody;
}
