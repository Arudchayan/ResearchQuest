import type { Paper } from "../types/database";
import { parseAuthorName } from "./authorName";
import { extractYear } from "./citation";
import { citationAfterSelection, citationInsertText } from "./citationInsert";
import { markdownLink } from "./markdownLink";
import { isValidUrl } from "./security";

/** One parenthetical author–year cluster, with independently clickable sources.
 * The editor's existing author–year format has no ordering control: retain
 * the user's chosen order, ignore duplicate paper IDs, and never invent a link.
 */
export function formatCitationCluster(papers: readonly Paper[]): string {
  const seen = new Set<string>();
  const entries = papers.flatMap(paper => {
    if (!paper.id || seen.has(paper.id)) return [];
    seen.add(paper.id);
    const first = paper.authors?.[0];
    const family = (first && parseAuthorName(first).family) || "Anonymous";
    const author = paper.authors?.length > 1 ? `${family} et al.` : family;
    const label = `${author}, ${extractYear(paper.publication_date)}`;
    const url = paper.doi ? `https://doi.org/${paper.doi}` : paper.source_url?.trim() || "";
    const escaped = markdownLink(label, url);
    return [/^https?:\/\//i.test(url) && isValidUrl(url) ? escaped.markdown : escaped.label];
  });
  return entries.length ? `(${entries.join("; ")})` : "";
}

export function clusterLinks(existing: readonly string[] | undefined, papers: readonly Paper[]): string[] {
  const links = [...(existing ?? [])];
  const seen = new Set(links);
  for (const { id } of papers) {
    if (id && !seen.has(id)) { links.push(id); seen.add(id); }
  }
  return links;
}

export function planClusterEdit(doc: string, from: number, to: number, citation: string, replaceSelection: boolean, maxLength: number) {
  if (!citation || !Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 0 || to < from || to > doc.length) return null;
  let insert: string;
  if (from !== to && !replaceSelection) {
    ({ from, insert } = citationAfterSelection(doc, from, to, citation));
    to = from;
  } else {
    insert = citationInsertText(doc, from, citation);
  }
  if (doc.length - (to - from) + insert.length > maxLength) return null;
  return { from, to, insert };
}
