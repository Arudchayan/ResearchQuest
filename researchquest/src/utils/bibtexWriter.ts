import type { Paper } from "../types/database";
import { MORE_AUTHORS, surname, type AuthorName } from "./authorName";
import { resolveIdentifier } from "./identifier";
import { cleanCitationKey } from "./paperFields";
import { toReference } from "./reference";
import { escapeTeX, escapeVerbatim } from "./tex";
import { BIBTEX_SHAPES } from "./paperWorkType";

/** 0 -> "a", 25 -> "z", 26 -> "aa", 27 -> "ab", … */
export function indexToLetters(i: number): string {
  let out = "";
  for (let n = i; n >= 0; n = Math.floor(n / 26) - 1) out = String.fromCharCode(97 + (n % 26)) + out;
  return out;
}

const asciiLetters = (text: string | undefined) => (text ?? "").replace(/[^a-zA-Z]/g, "");

/**
 * A key no other entry in `used` has: the imported one, or
 * `<surname><year><first title word>`. A second paper with the same key gets
 * `-a`, `-b`, …, unlike the `-2` an import gives. The key goes into `used`.
 */
export function makeKey(paper: Paper, used: Set<string>): string {
  const { authors, date } = toReference(paper);
  // The last word of the family name, so keys stay short.
  const last = authors[0] ? surname(authors[0]).split(" ").pop() : "";
  const word = paper.title?.trim().split(/\s+/)[0];
  const base =
    cleanCitationKey(paper.citation_key) ??
    `${asciiLetters(last) || "anon"}${date?.year ?? "nd"}${asciiLetters(word) || "untitled"}`;
  let key = base;
  for (let i = 0; used.has(key); i++) key = `${base}-${indexToLetters(i)}`;
  used.add(key);
  return key;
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

/**
 * "Family, Given" or "Family, Jr., Given", so no BibTeX program has to guess
 * where the surname starts. Braces keep a name whole when it is an
 * organization or contains a comma or the word "and".
 */
function bibtexName(name: AuthorName): string {
  const part = (text: string) => (/,|(?:^|\s)and(?:\s|$)/i.test(text) ? `{${escapeTeX(text)}}` : escapeTeX(text));
  if (name.literal && /[\s,]/.test(name.family)) return `{${escapeTeX(name.family)}}`;
  return [surname(name), name.suffix, name.given].filter(Boolean).map(part).join(", ");
}

/**
 * Bibliography styles lowercase titles, and braces stop them. "DNA", "iPhone"
 * and "I" always need them; in a title with lowercase words of its own, so does
 * every other capital, because it marks a name. "Deep Learning for Vision" is
 * left to the style.
 */
function protectedTitle(title: string): string {
  const [first = "", ...rest] = title.split(/(\s+)/);
  const sentenceCase = rest.some((word) => /^\p{Ll}{5}/u.test(word));
  const inside = /\p{L}\S*\p{Lu}|\p{Lu}\S*\d/u;
  const capital = sentenceCase ? /\p{Lu}/u : new RegExp(`${inside.source}|^\\P{L}*I\\P{L}*$`, "u");
  const written = (word: string, pattern: RegExp) =>
    pattern.test(word) ? `{${escapeTeX(word)}}` : escapeTeX(word);
  return written(first, inside) + rest.map((word) => written(word, capital)).join("");
}

const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");

/** One paper as a BibTeX entry; `key` is given when several share one file. */
export function generateBibTeX(paper: Paper, key = makeKey(paper, new Set())): string {
  const reference = toReference(paper);
  const { type, date, authors, moreAuthors, doi } = reference;
  const shape = BIBTEX_SHAPES[type];
  const arxivId = type === "preprint" && /^10\.48550\/arxiv\.(.+)$/.exec(resolveIdentifier(doi)?.doi ?? "")?.[1];
  const braced = (text: string) => text && `{${text}}`;
  const text = (value: string) => braced(escapeTeX(value));

  const fields: [string, string | undefined][] = [
    ["title", paper.title?.trim() ? braced(protectedTitle(reference.title)) : ""],
    ["author", braced([...authors.map(bibtexName), ...(moreAuthors ? [MORE_AUTHORS] : [])].join(" and "))],
    ["year", braced(date?.year ?? "")],
    // A bare month is a macro every style knows how to print.
    ["month", MONTHS[(date?.month ?? 0) - 1]],
    ["day", braced(date?.day ? String(date.day) : "")],
    [shape.venueField, text(reference.venue)],
    [shape.publisherField, text(reference.publisher)],
    ["volume", text(reference.volume)],
    ["number", text(reference.issue)],
    ["pages", braced(escapeTeX(reference.pages.replace(/-+/g, "–")).replace(/–/g, "--"))],
    ["doi", braced(escapeVerbatim(doi))],
    ["eprint", braced(arxivId || "")],
    ["archiveprefix", arxivId ? "{arXiv}" : ""],
    ["url", braced(escapeVerbatim(reference.url))],
    ["note", type === "preprint" ? "{Preprint}" : ""],
    // A blank line is TeX's paragraph break.
    [
      "abstract",
      braced(
        (paper.abstract ?? "")
          .split(/\n\s*\n/)
          .map((paragraph) => escapeTeX(paragraph.replace(/\s+/g, " ").trim()))
          .filter(Boolean)
          .join("\n\n"),
      ),
    ],
  ];
  const written = fields.flatMap(([name, value]) => (value ? [`  ${name} = ${value}`] : []));
  return `@${shape.entryType}{${key},\n${written.join(",\n")}\n}`;
}

export function convertPapersToBibTeX(papers: Paper[]): string {
  const keys = assignKeys(papers);
  return papers.map((paper) => generateBibTeX(paper, keys.get(paper))).join("\n\n");
}
