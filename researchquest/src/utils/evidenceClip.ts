import type { Paper } from "../types/database";

function sourceLink(value: string) {
  try {
    const url = new URL(value.trim());
    if ((url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password) {
      // Angle-bracket destinations preserve PDF anchors and parentheses.
      return url.href.replace(/</g, "%3C").replace(/>/g, "%3E");
    }
  } catch {
    // The form asks for an absolute web URL.
  }
  return null;
}

export function evidenceSource(paper: Pick<Paper, "source_url" | "doi">) {
  return sourceLink(paper.source_url ?? "") || (paper.doi ? `https://doi.org/${paper.doi}` : "");
}

const literal = (value: string) => value.replace(/[\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]/g, "\\$&");
const label = (value: string) => literal(value.trim().replace(/\s+/g, " "));

export function evidenceClip(
  paper: Pick<Paper, "title" | "doi">,
  draft: { excerpt: string; locator: string; version: string; url: string },
): string | null {
  const url = sourceLink(draft.url);
  const excerpt = draft.excerpt;
  const locator = label(draft.locator);
  const version = label(draft.version);
  if (!url || !excerpt.trim() || !locator || !version) return null;

  const quote = excerpt.split(/\r\n?|\n/).map((line) => `> ${literal(line).replace(/^ +/, (spaces) => "&#32;".repeat(spaces.length))}`).join("\n");
  const doi = paper.doi ? ` · DOI: ${label(paper.doi)}` : "";
  return `${quote}\n\nSource: [${label(paper.title) || "Open paper"}](<${url}>) · Locator: ${locator} · Version noted at capture: ${version} · Link not verified to match this version${doi}`;
}
