/**
 * Bibliography exports for several papers at once: RIS for reference managers,
 * and a sorted references section in one citation style.
 */
import type { Paper } from "../types/database";
import { surname, type AuthorName } from "./authorName";
import { indexToLetters } from "./bibtexWriter";
import { citationRuns, citationText, compareForList, extractYear, type CitationRun, type CitationStyle } from "./citation";
import { paragraphs } from "./paperFields";
import type { PaperWorkType } from "./paperWorkType";
import { toReference } from "./reference";

const RIS_TYPES: Record<PaperWorkType, string> = {
  "journal-article": "JOUR",
  "proceedings-article": "CPAPER",
  "book-chapter": "CHAP",
  book: "BOOK",
  preprint: "UNPB",
  dissertation: "THES",
  report: "RPRT",
  other: "GEN",
};

/**
 * RIS is line-based: a value must never start a new line, or a new tag. Only
 * an abstract keeps its paragraphs, as untagged lines that start with a space.
 */
const oneLine = (value: string) => value.replace(/[\s\p{Cc}]+/gu, " ").trim();

/** "Family, Given, Suffix". A closing comma keeps programs from splitting an organization. */
function risAuthor(name: AuthorName): string {
  if (name.literal) return /\s/.test(name.family) ? `${name.family},` : name.family;
  return [surname(name), name.given, name.suffix].filter(Boolean).join(", ");
}

function risRecord(paper: Paper): string {
  const { type, title, authors, moreAuthors, date, ...reference } = toReference(paper);
  const two = (n: number | undefined) => (n ? String(n).padStart(2, "0") : "");
  const [, start = reference.pages, end = ""] = /^([^-]+)-([^-]+)$/.exec(reference.pages) ?? [];
  const range = start !== end;
  const abstract = paragraphs(paper.abstract ?? "").map(oneLine).filter(Boolean);
  const fields: [string, string][] = [
    ["TY", RIS_TYPES[type]],
    ["ID", paper.citation_key || paper.id],
    ...authors.map((author): [string, string] => ["AU", risAuthor(author)]),
    ["AU", moreAuthors ? "et al." : ""],
    ["TI", title],
    ["T2", reference.venue],
    ["PB", reference.publisher],
    ["VL", reference.volume],
    ["IS", reference.issue],
    ["SP", range ? start : reference.pages],
    ["EP", range ? end : ""],
    ["PY", date?.year ?? ""],
    ["DA", date?.month ? `${date.year}/${two(date.month)}/${two(date.day)}/` : ""],
    ["DO", reference.doi],
    ["UR", reference.url],
    ["AB", abstract.join("\r\n\r\n ")],
  ];
  const lines = fields.flatMap(([tag, value]) => {
    const text = tag === "AB" ? value : oneLine(value);
    return text ? [`${tag}  - ${text}`] : [];
  });
  return [...lines, "ER  - "].join("\r\n");
}

export function convertPapersToRIS(papers: Paper[]): string {
  return papers.map((paper) => `${risRecord(paper)}\r\n`).join("\r\n");
}

/** Markdown control characters in a citation, left alone inside links. */
export const escapeMarkdown = (text: string) =>
  text
    .split(/(https?:\/\/\S+)/)
    .map((part, i) => (i % 2 ? part : part.replace(/[\\`*_[\]<>]/g, "\\$&")))
    .join("");

export const citationMarkdown = (runs: CitationRun[]): string =>
  runs.map(({ text, italic }) => (italic ? `*${escapeMarkdown(text)}*` : escapeMarkdown(text))).join("");

/** The papers in list order, each with the letter that tells it apart from others of its authors and year. */
export function letteredList(papers: Paper[], style: CitationStyle): { paper: Paper; letter: string }[] {
  const authorDate = style === "apa" || style === "harvard";
  const entries = [...papers].sort(compareForList(style)).map((paper) => {
    // What two entries must share to need a letter after the year.
    const year = extractYear(paper.publication_date);
    const [before = ""] = citationText(paper, style).split(year === "n.d." ? /\((?:n\.d\.|no date)\)/ : `(${year}`);
    return { paper, group: authorDate ? `${before}${year}` : "" };
  });
  const totals = new Map<string, number>();
  for (const { group } of entries) totals.set(group, (totals.get(group) ?? 0) + 1);
  const seen = new Map<string, number>();
  return entries.map(({ paper, group }) => {
    if (!group || totals.get(group)! < 2) return { paper, letter: "" };
    const n = seen.get(group) ?? 0;
    seen.set(group, n + 1);
    return { paper, letter: indexToLetters(n) };
  });
}

/** A Markdown "References" section, one paragraph per paper, italics kept. */
export function convertPapersToReferences(papers: Paper[], style: CitationStyle): string {
  const lines = letteredList(papers, style).map(({ paper, letter }) => citationMarkdown(citationRuns(paper, style, letter)));
  return lines.length ? `## References\n\n${lines.join("\n\n")}\n` : "";
}
