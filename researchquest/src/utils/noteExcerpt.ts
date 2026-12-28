/** Markdown read as words: what a row shows of a note's text. */
function plainLine(line: string): string {
  return line
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[\^[^\]]*\]:?/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/^\s*(?:>\s*)*(?:(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)?/, "")
    .replace(/(\*\*|__|~~|\*|`|\$\$)/g, "")
    .replace(/(^|\s)_([^_]+)_(?=\W|$)/g, "$1$2")
    .replace(/\s*\|\s*/g, " ")
    .trim();
}

/** Body text without headings, fences, rules or table rules. */
function prose(markdown: string): string[] {
  const lines: string[] = [];
  let fenced = false;
  for (const line of markdown.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    else if (!fenced && !/^\s*(#{1,6}\s|[-=*_|: ]{3,}\s*$)/.test(line)) {
      const text = plainLine(line);
      if (text) lines.push(text);
    }
  }
  return lines;
}

/** Ends before a capital or the end of the line, so "et al. (2020)" and "e.g. this" go on. */
const SENTENCE = /^.*?(?<!\b(?:al|cf|vs|Fig|Dr))[.?!](?=\s+\p{Lu}|\s*$)/u;

/**
 * The first sentence of a note, or, while searching, the passage that matched
 * so that the row shows why it is there. Only the start of a long note is read
 * unless a search has to go further.
 */
export function noteExcerpt(markdown: string, query = ""): string {
  const needle = query.trim().toLowerCase();
  if (needle) {
    const at = markdown.toLowerCase().indexOf(needle);
    if (at >= 0) {
      const passage = prose(markdown.slice(Math.max(0, at - 200), at + 200)).join(" ");
      const found = passage.toLowerCase().indexOf(needle);
      if (found >= 0) return found > 40 ? `…${passage.slice(found - 30)}` : passage;
    }
  }
  const text = prose(markdown.slice(0, 2000))[0] ?? "";
  return SENTENCE.exec(text)?.[0] ?? text;
}
