import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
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

type MarkdownTree = ReturnType<typeof fromMarkdown>;
type MarkdownNode = MarkdownTree["children"][number];

function parse(markdown: string) {
  return fromMarkdown(markdown, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
}

// Offsets necessarily move when an excerpt is copied.
function shape(node: unknown): string {
  return JSON.stringify(node, (key, value) => key === "position" ? undefined : value);
}

function definitions(tree: MarkdownTree) {
  const found = new Map<string, string>();
  function visit(node: MarkdownTree | MarkdownNode) {
    if (node.type === "definition" || node.type === "footnoteDefinition") {
      const key = node.type + ":" + node.identifier;
      if (!found.has(key)) {
        found.set(key, node.type === "definition" ? shape([node.url, node.title ?? null]) : shape(node.children));
      }
    }
    if ("children" in node) {
      for (const child of node.children) visit(child as MarkdownNode);
    }
  }
  visit(tree);
  return found;
}

/**
 * References and footnotes are document-scoped; open fences and HTML blocks
 * can consume the following source. Compare the actual GFM parse of each
 * excerpt to its standalone parse and verify its first definitions. Refuse
 * unsafe composition rather than silently changing a citation destination.
 */
function unsafeExcerpt(body: string, ranges: readonly { note: Note; start: number; end: number }[]): Note | undefined {
  // Validation sentinel only, never included in the saved digest.
  const combined = parse(body + "\n\n## Digest boundary check");
  const combinedDefinitions = definitions(combined);
  for (const { note, start, end } of ranges) {
    const standalone = parse(note.markdown_body ?? "");
    const overlapping = combined.children.filter((node) => {
      const from = node.position?.start.offset;
      const to = node.position?.end.offset;
      return from !== undefined && to !== undefined && from < end && to > start;
    });
    if (overlapping.some((node) => node.position!.start.offset! < start || node.position!.end.offset! > end) ||
      shape(overlapping) !== shape(standalone.children)) return note;
    for (const [key, definition] of definitions(standalone)) {
      if (combinedDefinitions.get(key) !== definition) return note;
    }
  }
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
  let body = `## Sources\n\n${links}\n\n## Synthesis\n\n\n---\n\n`;
  const ranges = sources.map((note, index) => {
    if (index) body += "\n\n---\n\n";
    body += `## Source ${index + 1}: ${linkLabel(note)}\n\n`;
    const start = body.length;
    body += note.markdown_body ?? "";
    return { note, start, end: body.length };
  });
  if (body.length > maxBody) return tooLong();
  let unsafe: Note | undefined;
  try { unsafe = unsafeExcerpt(body, ranges); }
  catch { return { ok: false, error: "The selected Markdown could not be safely checked. Choose fewer notes or use simpler formatting; no notes were changed." }; }
  if (unsafe) return {
    ok: false,
    error: `“${displayNoteTitle(unsafe)}” cannot be safely combined without changing its Markdown or citation destinations. Close any open code blocks or use inline links instead of conflicting references, then try again. No notes were changed.`,
  };
  return { ok: true, draft: newComposeDraft(`Digest from ${sources.length} selected notes`, "Research digest", body) };
}
