export interface LinkPassage {
  /** 1-based source line of the link. */
  readonly line: number;
  readonly excerpt: string;
}

/** Fenced blocks and code spans: a link written there is an example, not a citation. */
const CODE = /(?<![^\n])[ \t]*(`{3,}|~{3,})[\s\S]*?(?:\n[ \t]*\1[^\n]*|$)|(`+)(?:(?!\n\n)[\s\S])*?\2/g;
const MAX_PASSAGES = 3;

function plainText(markdown: string): string {
  return markdown
    .replace(/!?\[((?:\\.|[^\]\\])*)\]\([^)]*\)/g, "$1")
    .replace(/^[ \t]*(?:(?:[>#*+-]|\d+[.)]|\[[ xX]\])[ \t]+)*/, "")
    .replace(/\\(.)|[*_`~]/g, "$1");
}

/** The beginning of a Markdown text as one line of plain text. */
export const firstWords = (markdown: string): string =>
  markdown.slice(0, 400).split("\n").map(plainText).join(" ").replace(/\s+/g, " ").trim().slice(0, 200);

/** Where a note's body links to `/notes/<noteId>`, with the text around each link. */
export function noteLinkPassages(body: string, noteId: string, origin = window.location.origin): LinkPassage[] {
  const path = `/notes/${noteId}`;
  if (!body.includes(path)) return [];
  const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // A Markdown destination (route or full address), or a bare pasted address.
  const link = new RegExp(`(?:\\]\\(\\s*<?(?:${literal(origin)})?|${literal(origin)})${literal(path)}(?![\\w-])`);
  const lines = body.split("\n");
  const passages: LinkPassage[] = [];
  const masked = body.replace(CODE, (code) => code.replace(/[^\n]/g, " ")).split("\n");
  for (let index = 0; index < masked.length && passages.length < MAX_PASSAGES; index++) {
    const match = link.exec(masked[index] ?? "");
    if (!match) continue;
    const text = lines[index] ?? "";
    const start = match[0].startsWith("]") ? Math.max(0, text.lastIndexOf("[", match.index)) : match.index;
    const before = plainText(text.slice(0, start));
    const after = plainText(text.slice(start)).trim();
    const excerpt = `${before.length > 60 ? "…" : ""}${before.slice(-60)}${after.slice(0, 80)}${after.length > 80 ? "…" : ""}`.trim();
    passages.push({ line: index + 1, excerpt });
  }
  return passages;
}
