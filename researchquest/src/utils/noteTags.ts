/**
 * Extracts note tags from Markdown.
 *
 * Supported syntax: `#tag` where the tag starts with a letter, digit or
 * underscore and may contain hyphens between word characters (`#real-tag`).
 * The `#` must not follow a word character, `#`, `/`, `&` or a backslash, so
 * URL fragments, HTML entities, `##` runs and escaped hashes are ignored.
 * Fenced code, inline code, link destinations, autolinks and bare URLs are not
 * eligible text. Tags are de-duplicated case-insensitively, keeping the first
 * spelling.
 */
const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})/;

function stripFencedCode(markdown: string): string {
  const kept: string[] = [];
  let fence: { char: string; length: number } | null = null;
  for (const line of markdown.split(/\r?\n/)) {
    if (fence) {
      const close = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line)?.[1];
      if (close && close[0] === fence.char && close.length >= fence.length) fence = null;
      continue;
    }
    const open = FENCE_OPEN.exec(line)?.[1];
    if (open) {
      fence = { char: open[0] ?? "`", length: open.length };
      continue;
    }
    kept.push(line);
  }
  return kept.join("\n");
}

export function extractNoteTags(markdown: string): string[] {
  const text = stripFencedCode(markdown)
    .replace(/(`+)[\s\S]*?\1/g, " ")
    .replace(/<https?:\/\/[^>\s]*>/gi, " ")
    .replace(/\]\([^)\s]*(?:\s+"[^"]*")?\)/g, "] ")
    .replace(/\b(?:https?:\/\/|www\.)\S+/gi, " ");
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const match of text.matchAll(/(?<![\p{L}\p{N}_#/&\\])#([\p{L}\p{N}_]+(?:-[\p{L}\p{N}_]+)*)/gu)) {
    const tag = match[1];
    if (!tag || seen.has(tag.toLowerCase())) continue;
    seen.add(tag.toLowerCase());
    tags.push(tag);
  }
  return tags;
}

/**
 * Tags to store after the body changes. A stored tag that the previously
 * stored body does not produce was assigned explicitly (imported, or set
 * outside the editor), so it is kept. Tags the old body produced follow the
 * new body: removing a hashtag removes its tag. Body tags come first, in body
 * order; kept tags follow. Case-insensitive duplicates keep the first spelling.
 */
export function mergeNoteTags(
  storedTags: readonly string[] | null | undefined,
  storedBody: string | null | undefined,
  nextBody: string,
): string[] {
  const previouslyDerived = new Set(extractNoteTags(storedBody ?? "").map((tag) => tag.toLowerCase()));
  const merged = extractNoteTags(nextBody);
  const seen = new Set(merged.map((tag) => tag.toLowerCase()));
  for (const tag of storedTags ?? []) {
    const key = tag.toLowerCase();
    if (previouslyDerived.has(key) || seen.has(key)) continue;
    seen.add(key);
    merged.push(tag);
  }
  return merged;
}
