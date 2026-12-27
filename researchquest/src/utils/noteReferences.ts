import type { Paper } from "../types/database";
import { citationText, compareForList, type CitationStyle } from "./citation";

const HEADING = /^## References[ \t]*$/m;

/**
 * The change that puts a reference list for `papers` under "## References":
 * the section is replaced where the note already has one, and added at the end
 * where it does not. Text in other sections is left alone.
 */
export function referenceListChange(text: string, papers: readonly Paper[], style: CitationStyle) {
  const entries = [...papers].sort(compareForList(style)).map((paper) => `- ${citationText(paper, style)}`).join("\n");
  const section = `## References\n\n${entries}\n`;
  const heading = HEADING.exec(text);
  if (!heading) {
    const gap = !text ? "" : text.endsWith("\n\n") ? "" : text.endsWith("\n") ? "\n" : "\n\n";
    return { from: text.length, to: text.length, insert: `${gap}${section}` };
  }
  const start = heading.index;
  const rest = start + heading[0].length;
  const after = text.slice(rest).search(/^#{1,2} /m);
  if (after < 0) return { from: start, to: text.length, insert: section };
  return { from: start, to: rest + after, insert: `${section}\n` };
}
