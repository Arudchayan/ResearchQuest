/** Characters that could start or end inline syntax inside a link label. */
const LABEL_SYNTAX = /[\\`*_~[\]<>&|]/g;

/**
 * `[label](url)` whose rendered label is exactly `label` and whose destination
 * resolves to `url`, whatever brackets or parentheses they contain. The caller
 * validates the URL policy. Returns the escaped label for selecting it.
 */
export function markdownLink(label: string, url: string): { markdown: string; label: string } {
  const escapedLabel = label.replace(/\s+/g, " ").replace(LABEL_SYNTAX, "\\$&");
  const destination = url
    .replace(/[\\()]/g, "\\$&")
    .replace(/&(?=#?\w+;)/g, "\\&")
    .replace(/[\s<>]/g, (character) => encodeURIComponent(character));
  return { markdown: `[${escapedLabel}](${destination})`, label: escapedLabel };
}
