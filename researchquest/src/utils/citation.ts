import type { Paper } from "../types/database";
import { bibtexShapeForWorkType } from "./paperWorkType";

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

/**
 * Parses an author name string into parts.
 * Very basic implementation: assumes "First Middle Last" format.
 */
function parseAuthor(fullName: string) {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length === 0) return { last: "", first: "", middle: "" };
  if (parts.length === 1) return { last: parts[0]!, first: "", middle: "" };

  const last = parts[parts.length - 1]!;
  const first = parts[0]!;
  const middle = parts.slice(1, parts.length - 1).join(" ");
  return { last, first, middle };
}

/**
 * Formats authors for APA style.
 * Format: Last, F. M.
 */
function formatAuthorsAPA(authors: string[]): string {
  if (!authors || authors.length === 0) return "Anonymous";

  const formatted = authors.map((author) => {
    const { last, first, middle } = parseAuthor(author);
    const firstInitial = first && first.length > 0 ? `${first[0]!}.` : "";
    const middleInitial = middle && middle.length > 0 ? ` ${middle[0]!}.` : "";
    const initials = `${firstInitial}${middleInitial}`;
    return initials ? `${last}, ${initials}` : last;
  });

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

  const firstAuthor = parseAuthor(authors[0]!);
  const firstRest = [firstAuthor.first, firstAuthor.middle]
    .filter(Boolean)
    .join(" ");
  const firstFormatted = firstRest
    ? `${firstAuthor.last}, ${firstRest}`
    : firstAuthor.last;

  if (authors.length === 1) return firstFormatted;

  if (authors.length === 2) {
    return `${firstFormatted}, and ${authors[1]!}`;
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

  const firstAuthor = parseAuthor(authors[0]!);
  const firstRest = [firstAuthor.first, firstAuthor.middle]
    .filter(Boolean)
    .join(" ");
  const firstFormatted = firstRest
    ? `${firstAuthor.last}, ${firstRest}`
    : firstAuthor.last;

  if (authors.length === 1) return firstFormatted;

  if (authors.length <= 3) {
    const others = authors.slice(1).join(", and ");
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

  const formatted = authors.map((author) => {
    const { last, first, middle } = parseAuthor(author);
    const firstInitial = first && first.length > 0 ? first[0]! : "";
    const middleInitial = middle && middle.length > 0 ? middle[0]! : "";
    const initials = `${firstInitial}${middleInitial}`;
    return initials ? `${last}, ${initials}` : last;
  });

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
 * Generates a unique BibTeX citation key for a paper.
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
    const parsed = parseAuthor(paper.authors[0]!);
    const stripped = (parsed.last || "").replace(/[^a-zA-Z]/g, "");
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

  const base = `${last}${year}${word}`;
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
export function generateBibTeX(paper: Paper, used?: Set<string>): string {
  const { title, authors, publication_date, doi, source_url, abstract } = paper;

  const seen = used ?? new Set<string>();
  const citationKey = makeKey(paper, seen);

  let year = "nd";
  const y = extractYear(publication_date);
  if (y !== "n.d.") year = y;

  const fields: string[] = [];

  if (title) fields.push(`  title = {${escapeBibTeX(title)}}`);
  if (authors && authors.length > 0) {
    // Authors containing the word "and" (tested with /\s+and\s+/i so that
    // "Anderson" is NOT braced) are wrapped in {...} after escaping so the
    // " and " joiner stays unambiguous. NOTE: the downstream parseAuthors
    // splitter is naive and still splits inside braces, so corporate names
    // like "Rock and Roll Band" mangle on re-parse; accepted limitation.
    const bibAuthors = authors
      .map((a) => {
        const escaped = escapeBibTeX(a);
        return /\s+and\s+/i.test(a) ? `{${escaped}}` : escaped;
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

/** Venue and publisher as sentence-style segments (each ends with a period). */
function sourceSegments(paper: Paper): string {
  const parts = [paper.venue?.trim(), paper.publisher?.trim()]
    .filter((part): part is string => Boolean(part))
    .map((part) => (/[.!?]$/.test(part) ? part : `${part}.`));
  return parts.length ? ` ${parts.join(" ")}` : "";
}

/**
 * Generates an APA 7th edition citation.
 */
export function generateAPA(paper: Paper): string {
  const authorText = formatAuthorsAPA(paper.authors);
  const year = extractYear(paper.publication_date);
  const title = paper.title || "Untitled";

  let citation = `${authorText} (${year}). ${title}.${sourceSegments(paper)}`;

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
  const title = paper.title ? `"${paper.title}."` : '"Untitled."';
  const year = extractYear(paper.publication_date);

  let citation = `${authorText} ${title}`;

  citation += sourceSegments(paper);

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
  const title = paper.title ? `"${paper.title}."` : '"Untitled."';
  const year = extractYear(paper.publication_date);

  let citation = `${authorText} ${title}`;

  citation += sourceSegments(paper);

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
  const title = paper.title ? `'${paper.title}'` : `'Untitled'`;

  let citation = `${authorText} (${year}) ${title}.${sourceSegments(paper)}`;

  if (paper.doi) {
    citation += ` doi: ${paper.doi}`;
  } else if (paper.source_url) {
    citation += ` Available at: ${paper.source_url}`;
  }

  return citation;
}
