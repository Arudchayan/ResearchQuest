/**
 * Bibliography exports for several papers at once: RIS for reference managers,
 * and a sorted references section in one citation style.
 */
import type { Paper } from "../types/database";
import { parseAuthorName } from "./authorName";
import {
  extractYear,
  generateAPA,
  generateChicago,
  generateHarvard,
  generateMLA,
  splitCitationEmphasis,
  type CitationStyle,
} from "./citation";
import { normalizePaperWorkType, type PaperWorkType } from "./paperWorkType";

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

/** RIS is line-based: a value must never start a new line, or a new tag. */
const oneLine = (value: string) => value.replace(/[\s\p{Cc}]+/gu, " ").trim();

/** "Family, Given, Suffix"; organizations and mononyms stay whole. */
function risAuthor(author: string): string {
  const { family, given, suffix } = parseAuthorName(author);
  return [family, given, suffix].filter(Boolean).join(", ");
}

function risRecord(paper: Paper): string {
  // Records saved before work types existed are articles, as in BibTeX.
  const type = normalizePaperWorkType(paper.work_type) ?? "journal-article";
  const year = extractYear(paper.publication_date);
  const day = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(paper.publication_date ?? "");
  const fields: [string, string | null | undefined][] = [
    ["TY", RIS_TYPES[type]],
    ["ID", paper.citation_key || paper.id],
    ...(paper.authors ?? []).map((author): [string, string] => ["AU", risAuthor(author)]),
    ["TI", paper.title || "Untitled"],
    ["T2", paper.venue],
    ["PB", paper.publisher],
    ["VL", paper.volume],
    ["IS", paper.issue],
    ["SP", paper.pages?.split("-")[0]],
    ["EP", paper.pages?.split("-").slice(1).join("-")],
    ["PY", year === "n.d." ? null : year],
    ["DA", day ? `${day[1]}/${day[2]}/${day[3] ?? ""}/` : null],
    ["DO", paper.doi],
    ["UR", paper.source_url],
    ["AB", paper.abstract],
  ];
  const lines = fields.flatMap(([tag, value]) => {
    const text = oneLine(value ?? "");
    return text ? [`${tag}  - ${text}`] : [];
  });
  return [...lines, "ER  - "].join("\r\n");
}

export function convertPapersToRIS(papers: Paper[]): string {
  return papers.map((paper) => `${risRecord(paper)}\r\n`).join("\r\n");
}

const FORMATTERS: Record<CitationStyle, (paper: Paper) => string> = {
  apa: generateAPA,
  mla: generateMLA,
  chicago: generateChicago,
  harvard: generateHarvard,
};

/** Fixed locale, so the same papers order the same way on every device. */
const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });

/**
 * Author by author (family, then given; a shorter list first), then year and
 * title. APA and Harvard put the year first (undated first); MLA and Chicago
 * put the title first. Never depends on the order the papers arrive in.
 */
function referenceOrder(style: CitationStyle) {
  const authorDate = style === "apa" || style === "harvard";
  const names = (paper: Paper) =>
    (paper.authors?.length ? paper.authors : ["Anonymous"]).map(risAuthor);
  const year = (paper: Paper) => {
    const found = extractYear(paper.publication_date);
    return found === "n.d." ? "" : found;
  };
  return (a: Paper, b: Paper): number => {
    const left = names(a);
    const right = names(b);
    for (let i = 0; i < Math.min(left.length, right.length); i++) {
      const order = collator.compare(left[i]!, right[i]!);
      if (order) return order;
    }
    const byYear = collator.compare(year(a), year(b));
    const byTitle = collator.compare(a.title || "Untitled", b.title || "Untitled");
    return (
      left.length - right.length ||
      (authorDate ? byYear || byTitle : byTitle || byYear) ||
      collator.compare(FORMATTERS[style](a), FORMATTERS[style](b)) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
    );
  };
}

/** Markdown control characters in a citation, left alone inside links. */
const escapeMarkdown = (text: string) =>
  text
    .split(/(https?:\/\/\S+)/)
    .map((part, i) => (i % 2 ? part : part.replace(/[\\`*_[\]<>]/g, "\\$&")))
    .join("");

/** A Markdown "References" section, one paragraph per paper, italics kept. */
export function convertPapersToReferences(papers: Paper[], style: CitationStyle): string {
  const entries = [...papers].sort(referenceOrder(style)).map((paper) => {
    const citation = FORMATTERS[style](paper).replace(/\s+/g, " ");
    const year = extractYear(paper.publication_date);
    const mark = `(${year})`;
    const at = style === "apa" || style === "harvard" ? citation.indexOf(mark) : -1;
    // What two entries must share to be told apart by a letter after the year.
    const group = at < 0 ? "" : citation.slice(0, at + mark.length);
    return { paper, citation, year, at, group };
  });
  const totals = new Map<string, number>();
  for (const { group } of entries) totals.set(group, (totals.get(group) ?? 0) + 1);
  const seen = new Map<string, number>();

  const lines = entries.map(({ paper, citation, year, at, group }) => {
    let text = citation;
    if (group && totals.get(group)! > 1) {
      const n = seen.get(group) ?? 0;
      seen.set(group, n + 1);
      const letter = `${n >= 26 ? String.fromCharCode(96 + Math.floor(n / 26)) : ""}${String.fromCharCode(97 + (n % 26))}`;
      const suffixed = year === "n.d." ? `n.d.-${letter}` : `${year}${letter}`;
      text = `${text.slice(0, at)}(${suffixed})${text.slice(at + year.length + 2)}`;
    }
    const { before, emphasis, after } = splitCitationEmphasis(paper, style, text);
    const italic = emphasis ? `*${escapeMarkdown(emphasis)}*` : "";
    return `${escapeMarkdown(before)}${italic}${escapeMarkdown(after)}`;
  });

  return lines.length ? `## References\n\n${lines.join("\n\n")}\n` : "";
}
