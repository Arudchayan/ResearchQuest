/** List and quote markers, then the task box: `- [ ]`, `> 2. [x]`. */
const TASK = /^([ \t]*(?:(?:>|[-*+]|\d{1,9}[.)])[ \t]*)+\[)([ xX])\]/;

/** The one-character edit that ticks or unticks the task on this line. */
export function taskMarkerChange(line: { readonly from: number; readonly text: string }) {
  const match = TASK.exec(line.text);
  if (!match) return null;
  const from = line.from + (match[1] ?? "").length;
  return { from, to: from + 1, insert: match[2] === " " ? "x" : " " };
}
