import type { Paper } from "../types/database";
import { parseAuthorName, surname } from "./authorName";
import { paperPublicationYear } from "./paperYearFilter";

/** The two halves of "Yao 2022", how a paper is referred to in a margin. Either can be missing. */
export function citationKeyParts(paper: Pick<Paper, "authors" | "publication_date">): { author: string; year: string } {
  const [author] = paper.authors ?? [];
  return { author: author ? surname(parseAuthorName(author)) : "", year: String(paperPublicationYear(paper) ?? "") };
}

/** "Yao 2022", or "No author" when neither half is known. */
export function citationKey(paper: Pick<Paper, "authors" | "publication_date">): string {
  const { author, year } = citationKeyParts(paper);
  return [author, year].filter(Boolean).join(" ") || "No author";
}
