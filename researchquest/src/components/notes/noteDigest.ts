import type { Note } from "../../types/database";
import { displayNoteTitle } from "../../utils/text";
import { newComposeDraft, type NoteComposeDraft } from "./noteCompose";

type DigestResult = { ok: true; draft: NoteComposeDraft } | { ok: false; error: string };

function tooLong(): DigestResult {
  return { ok: false, error: "The selected notes exceed the new-note length limit. Choose fewer notes; nothing was truncated." };
}

/** Keep title text literal, including Markdown syntax and line breaks. */
function linkLabel(note: Note): string {
  return displayNoteTitle(note).replace(/\s+/g, " ").replace(/[\\[\]()*_`<>!#&~]/g, "\\$&");
}

/** A snapshot of explicitly selected, currently owned sources; never edits them.
 * Links are listed first, before any copied Markdown can affect their rendering.
 */
export function prepareNoteDigest(
  notes: readonly Note[], ids: readonly string[], owner: string | undefined, maxBody: number,
): DigestResult {
  const unique = [...new Set(ids)];
  if (!owner || unique.length < 2) return { ok: false, error: "Select at least two of your notes." };
  const sources: Note[] = [];
  let sourceLength = 0;
  for (const id of unique) {
    const note = notes.find((item) => item.id === id && item.user_id === owner);
    if (!note || !/^[\w-]+$/.test(note.id)) {
      return { ok: false, error: "A selected note is no longer available. Review the selection and try again." };
    }
    sourceLength += note.markdown_body?.length ?? 0;
    if (sourceLength > maxBody) return tooLong();
    sources.push(note);
  }
  const links = sources.map((note) => `- [${linkLabel(note)}](/notes/${note.id})`).join("\n");
  const excerpts = sources.map((note, index) => `## Source ${index + 1}: ${linkLabel(note)}\n\n${note.markdown_body ?? ""}`).join("\n\n---\n\n");
  const body = `## Sources\n\n${links}\n\n## Synthesis\n\n\n\n---\n\n${excerpts}`;
  if (body.length > maxBody) return tooLong();
  return { ok: true, draft: newComposeDraft(`Digest from ${sources.length} selected notes`, "Research digest", body) };
}
