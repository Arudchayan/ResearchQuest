/**
 * The edit that puts the selection (or an empty line) inside a fenced code
 * block. The fence goes on its own lines and outgrows any backtick run in the
 * code. The returned selection covers the code.
 */
export function codeBlockChange(doc: string, from: number, to: number, language: string) {
  const lineStart = doc.lastIndexOf("\n", from - 1) + 1;
  // Keep the first line's indentation when the selection starts after it.
  const start = from !== to && !doc.slice(lineStart, from).trim() ? lineStart : from;
  const selected = doc.slice(start, to);
  const code = selected.replace(/\n$/, "");
  const longestRun = Math.max(2, ...(code.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(longestRun + 1);
  const before = start > 0 && doc.charAt(start - 1) !== "\n" ? "\n" : "";
  const endsLine = selected.endsWith("\n") || to === doc.length || doc.charAt(to) === "\n";
  const after = selected.endsWith("\n") || !endsLine ? "\n" : "";
  const opening = `${before}${fence}${language}\n`;
  const anchor = start + opening.length;
  return {
    changes: { from: start, to, insert: `${opening}${code}\n${fence}${after}` },
    selection: { anchor, head: anchor + code.length },
  };
}
