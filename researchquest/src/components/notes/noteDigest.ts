import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import { toHast } from "mdast-util-to-hast";
import rehypeSanitize from "rehype-sanitize";
import { HEADING_ID_PREFIX, rehypeHeadingAnchors } from "../../utils/headingAnchors";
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

type Excerpt = { note: Note; start: number; end: number };

// Use the actual renderer's sanitized HAST heading IDs and positions, not a
// second implementation of the slug allocator. Link labels can contain
// emphasis, inline code, entities, images and nested headings.
function headingIds(tree: MarkdownTree): Map<number, string> {
  const rendered = toHast(tree, { allowDangerousHtml: true });
  if (!rendered || rendered.type !== "root") throw new Error("Invalid note tree");
  const safe = rehypeSanitize()(rendered);
  rehypeHeadingAnchors()(safe);
  const result = new Map<number, string>();
  function visit(node: typeof safe | typeof safe.children[number]) {
    if (node.type === "element" && /^h[1-6]$/.test(node.tagName) &&
      typeof node.properties.id === "string" && node.position?.start.offset !== undefined) {
      result.set(node.position.start.offset, node.properties.id);
    }
    if ("children" in node) node.children.forEach(visit);
  }
  visit(safe);
  return result;
}

function fragmentName(fragment: string) {
  try { return decodeURIComponent(fragment.slice(1)); } catch { return ""; }
}

function resolveHeading(value: string, ids: { has(id: string): boolean }): string | undefined {
  if (!value) return undefined;
  return [value, HEADING_ID_PREFIX + value, value.replace(/^note-reader-/, "")].find((id) => ids.has(id));
}

type DestinationNode = Extract<MarkdownNode, { type: "link" | "definition" }>;

function fragmentEdit(source: string, node: DestinationNode, id: string) {
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;
  if (start === undefined || end === undefined) return undefined;
  // Start at the end of the parsed label, so brackets inside an emphasized
  // label cannot be mistaken for the link's delimiter.
  const labelEnd = node.type === "link" ? (node.children[node.children.length - 1]?.position?.end.offset ?? start + 1) : start;
  const tail = source.slice(labelEnd, end);
  const match = node.type === "link"
    ? /^\]\(\s*(?:<([^<>\r\n]*)>|([^\s)]+))/.exec(tail)
    : /^\[(?:\\.|[^\]\\])*\]:\s*(?:<([^<>\r\n]*)>|([^\s]+))/.exec(tail);
  const raw = match?.[1] ?? match?.[2];
  if (!raw || !match) return undefined;
  const from = labelEnd + match[0].lastIndexOf(raw);
  return { from, to: from + raw.length, text: "#" + encodeURIComponent(id) };
}

/** Compare each standalone excerpt and its first definitions, and optionally
 * retarget heading links whose occurrence moved. Check rewritten excerpts
 * again, since reference definitions can collide after retargeting. */
function checkExcerpts(body: string, ranges: readonly Excerpt[], retarget: boolean): Note[] | Note {
  const combined = parse(body + "\n\n## Digest boundary check");
  const combinedDefinitions = definitions(combined);
  const projected = retarget ? headingIds(combined) : new Map<number, string>();
  const projectedNames = new Set([...projected].filter(([offset]) => offset < body.length).map(([, id]) => id));
  const notes: Note[] = [];
  for (const { note, start, end } of ranges) {
    const source = note.markdown_body ?? "";
    const standalone = parse(source);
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
    if (!retarget) { notes.push(note); continue; }
    const mapping = new Map<string, string>();
    for (const [offset, id] of headingIds(standalone)) {
      const target = projected.get(start + offset);
      if (!target) return note;
      mapping.set(id, target);
    }
    const edits: NonNullable<ReturnType<typeof fragmentEdit>>[] = [];
    let unsafe = false;
    function visit(node: MarkdownTree | MarkdownNode) {
      if ((node.type === "link" || node.type === "definition") && node.url.startsWith("#")) {
        const fragment = fragmentName(node.url);
        // SectionLinks treats #L<number> as a 1-based source line in Preview.
        // Explicit /notes/<id>#L<number> links never enter this branch.
        const line = /^L([1-9]\d*)$/.exec(fragment);
        let target: string | undefined;
        if (line) {
          const breaks = /\r\n?|\n/;
          const number = Number(line[1]);
          if (number > source.split(breaks).length) unsafe = true;
          else target = "L" + (number + body.slice(0, start).split(breaks).length - 1);
        } else {
          const localId = resolveHeading(fragment, mapping);
          if (!localId) {
            if (resolveHeading(fragment, projectedNames)) unsafe = true;
          } else if (mapping.get(localId) !== localId) target = mapping.get(localId);
        }
        if (target) {
          const edit = fragmentEdit(source, node, target);
          if (edit) edits.push(edit); else unsafe = true;
        }
      }
      if ("children" in node) for (const child of node.children) visit(child as MarkdownNode);
    }
    visit(standalone);
    if (unsafe) return note;
    let rewritten = source;
    for (const { from, to, text } of edits.sort((a, b) => b.from - a.from)) {
      rewritten = rewritten.slice(0, from) + text + rewritten.slice(to);
    }
    notes.push(rewritten === source ? note : { ...note, markdown_body: rewritten });
  }
  return notes;
}

function assemble(sources: readonly Note[]) {
  const links = sources.map((note) => `- [${linkLabel(note)}](/notes/${note.id})`).join("\n");
  let body = `## Sources\n\n${links}\n\n## Synthesis\n\n\n---\n\n`;
  const ranges = sources.map((note, index) => {
    if (index) body += "\n\n---\n\n";
    body += `## Source ${index + 1}: ${linkLabel(note)}\n\n`;
    const start = body.length;
    body += note.markdown_body ?? "";
    return { note, start, end: body.length };
  });
  return { body, ranges };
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
  let { body, ranges } = assemble(sources);
  if (body.length > maxBody) return tooLong();
  let unsafe: Note | undefined;
  try {
    const rewritten = checkExcerpts(body, ranges, true);
    if (!Array.isArray(rewritten)) unsafe = rewritten;
    else if (rewritten.some((note, index) => note !== sources[index])) {
      ({ body, ranges } = assemble(rewritten));
      if (body.length > maxBody) return tooLong();
      const checked = checkExcerpts(body, ranges, false);
      if (!Array.isArray(checked)) unsafe = checked;
    }
  } catch {
    return { ok: false, error: "The selected Markdown could not be safely checked. Choose fewer notes or use simpler formatting; no notes were changed." };
  }
  if (unsafe) return {
    ok: false,
    error: `“${displayNoteTitle(unsafe)}” cannot be safely combined without changing its Markdown or citation destinations. Close any open code blocks, use inline links instead of conflicting references, or fix unresolved links, then try again. No notes were changed.`,
  };
  return { ok: true, draft: newComposeDraft(`Digest from ${sources.length} selected notes`, "Research digest", body) };
}
