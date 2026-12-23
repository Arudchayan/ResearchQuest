import type { Paper } from "../types/database";
import { displayAuthor, parseAuthorName } from "./authorName";
import { bibtexShapeForWorkType, normalizePaperWorkType } from "./paperWorkType";
import { cleanCitationKey } from "./paperFields";

/**
 * Extracts the year from a date string or year string.
 */
export function extractYear(dateString?: string): string {
  if (!dateString) return "n.d.";

  // Any 4-digit run (covers ISO dates, "Oct 25, 2023", bare years)
  const match = dateString.match(/\d{4}/);
  if (match) return match[0];

  // Last resort: full Date parsing (e.g. for "two thousand twenty three")
  const dateYear = new Date(dateString).getFullYear();
  return isNaN(dateYear) ? "n.d." : dateYear.toString();
}

/**
 * Escapes a string for use inside a BibTeX braced field value.
 * Order matters: backslash first, then braces, then BibTeX specials.
 * Each of `& % $ # _ ~ ^` is prefixed with a backslash.
 * The citation key and numeric year must NOT be passed through this.
 */
export function escapeBibTeX(s: string): string {
  return s
    .replace(/\\/g, "\\\\")
    .replace(/\{/g, "\\{")
    .replace(/\}/g, "\\}")
    .replace(/([&%$#_~^])/g, "\\$1");
}

/** First letter of the first given name, and of what follows it. */
function givenInitials(given: string): string[] {
  const [first, ...rest] = given.split(" ");
  return [first?.[0], rest.join(" ")[0]].filter((c): c is string => Boolean(c));
}

/** "Family, Given[, Jr.]", or the name alone for organizations and mononyms. */
function invertedName(author: string): string {
  const { family, given, suffix } = parseAuthorName(author);
  return [family, given, suffix].filter(Boolean).join(", ");
}

/** "Family, F. M." with `dot` "." and `gap` " "; "Family, FM" with neither. */
function initialedName(author: string, dot: string, gap: string): string {
  const { family, given, suffix } = parseAuthorName(author);
  const initials = givenInitials(given).map((c) => c + dot).join(gap);
  return [family, initials, suffix].filter(Boolean).join(", ");
}

/**
 * Formats authors for APA style.
 * Format: Last, F. M.
 */
function formatAuthorsAPA(authors: string[]): string {
  if (!authors || authors.length === 0) return "Anonymous";

  const formatted = authors.map((author) => initialedName(author, ".", " "));

  if (formatted.length === 1) return formatted[0]!;
  if (formatted.length === 2) return `${formatted[0]!} & ${formatted[1]!}`;
  if (formatted.length <= 20) {
    return `${formatted.slice(0, -1).join(", ")}, & ${formatted[formatted.length - 1]!}`;
  }
  // For > 20 authors (APA 7th), list first 19, ..., last author
  return `${formatted.slice(0, 19).join(", ")} ... ${formatted[formatted.length - 1]!}`;
}

/**
 * Formats authors for MLA style.
 * Format: Last, First M.
 * 1 author: Last, First.
 * 2 authors: Last, First, and First Last.
 * 3+ authors: Last, First, et al.
 */
function formatAuthorsMLA(authors: string[]): string {
  if (!authors || authors.length === 0) return "Anonymous";

  const firstFormatted = invertedName(authors[0]!);

  if (authors.length === 1) return firstFormatted;

  if (authors.length === 2) {
    return `${firstFormatted}, and ${displayAuthor(authors[1]!)}`;
  }

  return `${firstFormatted}, et al.`;
}

/**
 * Formats authors for Chicago style.
 * Format: Last, First M.
 * 1 author: Last, First.
 * 2-3 authors: Last, First, and First Last.
 * 4+ authors: Last, First, et al.
 */
function formatAuthorsChicago(authors: string[]): string {
  if (!authors || authors.length === 0) return "Anonymous";

  const firstFormatted = invertedName(authors[0]!);

  if (authors.length === 1) return firstFormatted;

  if (authors.length <= 3) {
    const others = authors.slice(1).map(displayAuthor).join(", and ");
    return `${firstFormatted}, and ${others}`;
  }

  return `${firstFormatted}, et al.`;
}

/**
 * Formats authors for Harvard style.
 * Format: Last, F.M.
 */
function formatAuthorsHarvard(authors: string[]): string {
  if (!authors || authors.length === 0) return "Anonymous";

  const formatted = authors.map((author) => initialedName(author, "", ""));

  if (formatted.length === 1) return formatted[0]!;
  if (formatted.length === 2) return `${formatted[0]!} and ${formatted[1]!}`;

  // Harvard style typically lists all up to a certain number, then et al.
  // Using simplified rule: > 3 => et al.
  if (formatted.length > 3) {
    return `${formatted[0]!} et al.`;
  }

  return (
    formatted.slice(0, -1).join(", ") +
    ` and ${formatted[formatted.length - 1]!}`
  );
}

/**
 * Generates a unique BibTeX citation key for a paper. An imported key is kept
 * as the base; otherwise
 * base = `${last}${year}${word}` where last is the first author's last name
 * stripped of `[^a-zA-Z]` (or "anon"), year is the 4-digit year (or "nd"),
 * and word is the first title word stripped of `[^a-zA-Z]` (or "untitled").
 * First use keeps base; collisions get `base-a`, `base-b`, … (hyphenated,
 * deliberately distinct from the import `-2` numeric scheme).
 * The caller-supplied `used` set is updated in place.
 */
export function makeKey(paper: Paper, used: Set<string>): string {
  let last = "anon";
  if (paper.authors && paper.authors.length > 0) {
    // The last word of the family name, so keys stay short.
    const family = parseAuthorName(paper.authors[0]!).family.split(" ").pop() ?? "";
    const stripped = family.replace(/[^a-zA-Z]/g, "");
    if (stripped) last = stripped;
  }

  let year = "nd";
  const y = extractYear(paper.publication_date);
  if (y !== "n.d.") year = y;

  let word = "untitled";
  if (paper.title) {
    const words = paper.title.trim().split(/\s+/).filter(Boolean);
    if (words.length > 0) {
      const stripped = words[0]!.replace(/[^a-zA-Z]/g, "");
      if (stripped) word = stripped;
    }
  }

  const base = cleanCitationKey(paper.citation_key) ?? `${last}${year}${word}`;
  if (!used.has(base)) {
    used.add(base);
    return base;
  }
  let i = 0;
  while (true) {
    const candidate = `${base}-${indexToLetters(i)}`;
    if (!used.has(candidate)) {
      used.add(candidate);
      return candidate;
    }
    i++;
  }
}

/** 0 -> "a", 25 -> "z", 26 -> "aa", 27 -> "ab", … */
function indexToLetters(i: number): string {
  let n = i;
  let out = "";
  do {
    out = String.fromCharCode(97 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
}

/**
 * Generates a BibTeX citation string for a given paper.
 * @param paper The paper object
 * @param used Optional shared set for bulk-key dedup. When omitted a local
 * set is created, so the single-paper path is unchanged — but collisions
 * across separate single-paper calls are then possible; bulk exports must
 * share one set.
 * @returns The BibTeX string
 */
export function generateBibTeX(paper: Paper, used?: Set<string>, key?: string): string {
  const { title, authors, publication_date, doi, source_url, abstract } = paper;

  const seen = used ?? new Set<string>();
  const citationKey = key ?? makeKey(paper, seen);

  let year = "nd";
  const y = extractYear(publication_date);
  if (y !== "n.d.") year = y;

  const fields: string[] = [];

  if (title) fields.push(`  title = {${escapeBibTeX(title)}}`);
  if (authors && authors.length > 0) {
    // Organizations, and names containing the word "and" (tested with
    // /\s+and\s+/i so that "Anderson" is NOT braced), are wrapped in {...}
    // after escaping so BibTeX keeps them whole.
    const bibAuthors = authors
      .map((a) => {
        const { family, literal } = parseAuthorName(a);
        const name = literal ? family : a;
        const braced = (literal && /\s/.test(name)) || /\s+and\s+/i.test(name);
        const escaped = escapeBibTeX(name);
        return braced ? `{${escaped}}` : escaped;
      })
      .join(" and ");
    fields.push(`  author = {${bibAuthors}}`);
  }
  if (year !== "nd") fields.push(`  year = {${year}}`);
  const shape = bibtexShapeForWorkType(paper.work_type);
  if (paper.venue?.trim()) {
    fields.push(`  ${shape.venueField} = {${escapeBibTeX(paper.venue.trim())}}`);
  }
  if (paper.publisher?.trim()) {
    fields.push(
      `  ${shape.publisherField} = {${escapeBibTeX(paper.publisher.trim())}}`,
    );
  }
  if (paper.volume) fields.push(`  volume = {${escapeBibTeX(paper.volume)}}`);
  if (paper.issue) fields.push(`  number = {${escapeBibTeX(paper.issue)}}`);
  if (paper.pages) fields.push(`  pages = {${escapeBibTeX(paper.pages.replace(/-+/g, "--"))}}`);
  if (doi) fields.push(`  doi = {${escapeBibTeX(doi)}}`);
  if (source_url) fields.push(`  url = {${escapeBibTeX(source_url)}}`);
  if (abstract) {
    const cleanAbstract = abstract
      .replace(/\r?\n/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    fields.push(`  abstract = {${escapeBibTeX(cleanAbstract)}}`);
  }

  return `@${shape.entryType}{${citationKey},
${fields.join(",\n")}
}`;
}

/**
 * Keys for a whole export. Imported keys are claimed first, the earliest saved
 * paper first, so neither a generated key nor a later twin can take one.
 */
export function assignKeys(papers: readonly Paper[]): Map<Paper, string> {
  const used = new Set<string>();
  const claim = [...papers].sort(
    (a, b) =>
      Number(!a.citation_key) - Number(!b.citation_key) ||
      (a.citation_key ? (a.created_at ?? "").localeCompare(b.created_at ?? "") : 0),
  );
  return new Map(claim.map((paper) => [paper, makeKey(paper, used)]));
}

/** The venue with its volume, issue and pages as the style writes them. */
function located(paper: Paper, style: CitationStyle): string | undefined {
  const venue = paper.venue?.trim();
  if (!venue) return venue;
  const { volume, issue, pages } = paper;
  const range = pages?.replace(/-+/g, "–");
  const pp = range && `${range.includes("–") ? "pp." : "p."} ${range}`;
  const number = issue ? `(${issue})` : "";
  const named = [volume && `vol. ${volume}`, issue && `no. ${issue}`];
  if (style === "mla") return [venue, ...named, pp].filter(Boolean).join(", ");
  if (style === "chicago") {
    const issued = [volume, issue && `no. ${issue}`].filter(Boolean).join(", ");
    return `${venue}${issued && ` ${issued}`}${range ? `: ${range}` : ""}`;
  }
  const issued = `${volume ?? ""}${number}`;
  return [venue, issued, style === "harvard" ? pp : range].filter(Boolean).join(", ");
}

/** Venue and publisher as sentence-style segments (each ends with a period). */
function sourceSegments(paper: Paper, style: CitationStyle): string {
  const parts = [located(paper, style), paper.publisher?.trim()]
    .filter((part): part is string => Boolean(part))
    .map((part) => (/[.!?]$/.test(part) ? part : `${part}.`));
  return parts.length ? ` ${parts.join(" ")}` : "";
}

export type CitationStyle = "apa" | "mla" | "chicago" | "harvard";

/**
 * Whether the style italicises the work's own title (it stands alone) rather
 * than quoting or leaving it plain inside a container.
 */
function hasStandaloneTitle(paper: Paper, style: CitationStyle): boolean {
  const type = normalizePaperWorkType(paper.work_type);
  if (type === "book" || type === "report") return true;
  if (type === "dissertation") return style !== "chicago";
  return type === "preprint" && style === "apa";
}

/**
 * Splits a generated citation around the one span its style italicises: a
 * standalone title, otherwise the journal, proceedings or book containing the
 * work. `emphasis` is empty when there is neither.
 */
export function splitCitationEmphasis(
  paper: Paper,
  style: CitationStyle,
  citation: string,
): { before: string; emphasis: string; after: string } {
  const type = normalizePaperWorkType(paper.work_type) ?? "journal-article";
  const title = paper.title || "Untitled";
  const titleAt = citation.indexOf(title);
  let emphasis = "";
  let at = -1;
  if (hasStandaloneTitle(paper, style)) {
    emphasis = title;
    at = titleAt;
  } else if (
    ["journal-article", "proceedings-article", "book-chapter"].includes(type) ||
    (type === "preprint" && style === "mla")
  ) {
    emphasis = paper.venue?.trim() ?? "";
    if (emphasis) at = citation.indexOf(emphasis, titleAt + title.length);
  }
  if (at < 0) return { before: citation, emphasis: "", after: "" };
  return {
    before: citation.slice(0, at),
    emphasis,
    after: citation.slice(at + emphasis.length),
  };
}

/** A title in the quotes its style uses, or bare when it stands alone. */
function quotedTitle(paper: Paper, style: CitationStyle, mark: string): string {
  const title = paper.title || "Untitled";
  if (hasStandaloneTitle(paper, style)) return `${title}.`;
  return mark === '"' ? `"${title}."` : `${mark}${title}${mark}.`;
}

/**
 * Generates an APA 7th edition citation.
 */
export function generateAPA(paper: Paper): string {
  const authorText = formatAuthorsAPA(paper.authors);
  const year = extractYear(paper.publication_date);
  const title = paper.title || "Untitled";

  let citation = `${authorText} (${year}). ${title}.${sourceSegments(paper, "apa")}`;

  if (paper.doi) {
    citation += ` https://doi.org/${paper.doi}`;
  } else if (paper.source_url) {
    citation += ` ${paper.source_url}`;
  }

  return citation;
}

/**
 * Generates an MLA 9th edition citation.
 */
export function generateMLA(paper: Paper): string {
  const authorText = formatAuthorsMLA(paper.authors);
  const title = quotedTitle(paper, "mla", '"');
  const year = extractYear(paper.publication_date);

  let citation = `${authorText} ${title}`;

  citation += sourceSegments(paper, "mla");

  if (year !== "n.d.") {
    citation += ` ${year}.`;
  }

  if (paper.doi) {
    citation += ` doi:${paper.doi}.`;
  } else if (paper.source_url) {
    citation += ` ${paper.source_url}.`;
  }

  return citation.trim();
}

/**
 * Generates a Chicago 17th edition (Notes and Bibliography) citation.
 */
export function generateChicago(paper: Paper): string {
  const authorText = formatAuthorsChicago(paper.authors);
  const title = quotedTitle(paper, "chicago", '"');
  const year = extractYear(paper.publication_date);

  let citation = `${authorText} ${title}`;

  citation += sourceSegments(paper, "chicago");

  if (year !== "n.d.") {
    citation += ` (${year}).`;
  }

  if (paper.doi) {
    citation += ` https://doi.org/${paper.doi}.`;
  } else if (paper.source_url) {
    citation += ` ${paper.source_url}.`;
  }

  return citation;
}

/**
 * Generates a Harvard style citation.
 */
export function generateHarvard(paper: Paper): string {
  const authorText = formatAuthorsHarvard(paper.authors);
  const year = extractYear(paper.publication_date);
  const title = quotedTitle(paper, "harvard", "'");

  let citation = `${authorText} (${year}) ${title}${sourceSegments(paper, "harvard")}`;

  if (paper.doi) {
    citation += ` doi: ${paper.doi}`;
  } else if (paper.source_url) {
    citation += ` Available at: ${paper.source_url}`;
  }

  return citation;
}
