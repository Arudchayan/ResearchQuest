/**
 * References in four styles: APA 7, MLA 9, Chicago 17 (notes and bibliography)
 * and Harvard as Cite Them Right 12 sets it.
 *
 * The wording of every branch comes from the official CSL styles;
 * `test/fixtures/citations.json` holds their output for awkward real works and
 * lists the few places this file departs from them.
 */
import type { Paper } from "../types/database";
import { isCjkName, surname, type AuthorName } from "./authorName";
import { parseDate, toReference, type Reference } from "./reference";
import { headline } from "./titleCase";

export type CitationStyle = "apa" | "mla" | "chicago" | "harvard";

export const CITATION_STYLES: Record<CitationStyle, string> = {
  apa: "APA 7",
  mla: "MLA 9",
  chicago: "Chicago 17",
  harvard: "Harvard (Cite Them Right)",
};

/** A stretch of a reference, set in italics or not. */
export interface CitationRun {
  text: string;
  italic: boolean;
}

export function extractYear(date?: string | null): string {
  return parseDate(date)?.year ?? "n.d.";
}

// Styles build one string; these mark its italics until it is split into runs.
const ON = "\uE000";
const OFF = "\uE001";
/** Before a closing quotation mark, which looks like an apostrophe. */
const CLOSE = "\uE002";
const APOSTROPHE = "\uE003";

export const italic = (text: string) => text && `${ON}${text}${OFF}`;
export const join = (separator: string, ...parts: string[]) => parts.filter(Boolean).join(separator);
/** Adds a comma, inside the closing quotation marks where they are American. */
export function comma(text: string, british = false): string {
  const at = british ? text.length : text.search(/(?:\uE002[”’])*$/);
  return `${text.slice(0, at)},${text.slice(at)}`;
}
/** Closes a sentence that no period, question mark or exclamation mark closes. */
export function stop(text: string, british = false): string {
  if (/(?:^|[.?!])(?:\uE002[”’]|\uE001)*$/.test(text)) return text;
  // American punctuation goes inside a closing quotation mark.
  const closing = british ? "" : /(?:\uE002[”’])*\uE001?$/.exec(text)![0];
  const at = text.length - (closing.includes(CLOSE) ? closing.length : 0);
  return `${text.slice(0, at)}.${text.slice(at)}`;
}
const sentences = (...parts: string[]) => parts.filter(Boolean).map((part) => stop(part)).join(" ");
const british = (...parts: string[]) => parts.filter(Boolean).map((part) => stop(part, true)).join(" ");

const quoted = (text: string) => `“${stop(text)}${CLOSE}”`;

/** Apostrophes that open or close a word: "'90s", "'68", "rock 'n' roll", "'em". */
const settled = (text: string) =>
  text
    .replace(/([\p{L}\p{N}.])['‘’](?=[\p{L}\p{N}])/gu, `$1${APOSTROPHE}`)
    .replace(/(^|[^\p{L}\p{N}])['‘’](n)['‘’](?![\p{L}\p{N}])/giu, `$1${APOSTROPHE}$2${APOSTROPHE}`)
    .replace(/(^|[^\p{L}\p{N}])['‘’](?=(?:\d\ds?|t|em|til|tis|twas|cause)(?![\p{L}\p{N}]))/giu, `$1${APOSTROPHE}`);

/**
 * Straight quotes to curly ones. Double quotes take the outer marks and single
 * ones the inner. Quotations within quotations take turns, so one inside a
 * quoted title changes from double to single.
 */
function typeset(text: string, marks: readonly [string, string], depth = 0): string {
  const chars = [...settled(text)];
  const word = (char: string | undefined) => !!char && /[\p{L}\p{N}]/u.test(char);
  const kindOf = (char: string) => (/['‘’]/.test(char) ? "'" : /["“”]/.test(char) ? '"' : "");
  // Where each kind of quotation can last close, so an opening mark knows it has a partner.
  const lastClose: Record<string, number> = {};
  chars.forEach((char, i) => {
    if (/[‘“]/.test(char) || !chars[i - 1]?.trim()) return;
    if (kindOf(char) !== "'" || !word(chars[i + 1])) lastClose[kindOf(char)] = i;
  });
  const open: string[] = [];
  let turn = depth;
  return chars
    .map((char, i) => {
      const kind = kindOf(char);
      if (!kind) return char;
      const before = chars[i - 1];
      if (open[open.length - 1] === kind && !/[“‘]/.test(char) && before !== " ") {
        open.pop();
        return CLOSE + marks[--turn % 2]![1];
      }
      if (!/[’”]/.test(char) && !word(before) && (lastClose[kind] ?? 0) > i + 1) {
        // Single quotations stay single, unless they are inside others.
        if (!open.length) turn = depth || (kind === "'" ? 1 : 0);
        open.push(kind);
        return marks[turn++ % 2]![0];
      }
      return kind === "'" ? APOSTROPHE : char;
    })
    .join("");
}

const US = ["“”", "‘’"] as const;
const UK = ["‘’", "“”"] as const;

const MONTHS = "January February March April May June July August September October November December".split(" ");
const MLA_MONTHS = "Jan. Feb. Mar. Apr. May June July Aug. Sept. Oct. Nov. Dec.".split(" ");

/**
 * "JA" and "JRR" are how PubMed writes initials. "ANN" is a name in capitals,
 * and so is "LI" where the surname is in capitals too.
 */
const runTogether = ({ given, family }: AuthorName) =>
  /^\p{Lu}{2,3}$/u.test(given) &&
  (!/[AEIOUY]/.test(given.normalize("NFD")) || (given.length < 3 && /\p{Ll}/u.test(family)));

/** "J.R.R." and "JRR" to "J. R. R."; full names stay. */
const spaced = (name: AuthorName) =>
  (runTogether(name) ? [...name.given].join(" ") : name.given)
    .replace(/\.(?=[^\s-])/g, ". ")
    .replace(/(^|[\s-])(\p{Lu})(?=[\s-]|$)/gu, "$1$2.");

/** "Jean-Paul R." to "J.-P. R."; "ibn" and abbreviations such as "Md." stay. */
export function initials(name: AuthorName, gap: string): string {
  if (!name.given) return "";
  const words = spaced(name).split(" ");
  const named = words.some((word) => /^\P{Ll}/u.test(word));
  return words
    .map((word) => {
      if (named && /^\p{Ll}/u.test(word)) return ` ${word} `;
      const parts = word.split("-").filter((part, i) => !i || /^\P{Ll}/u.test(part));
      return parts.map((part) => (/\p{Ll}\.$/u.test(part) ? part : `${[...part][0]}.`)).join("-") + gap;
    })
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

/** "Family, Given[, Jr.]", or the whole of a name that is not inverted. */
function inverted(name: AuthorName, given: string, demote = false): string {
  if (isCjkName(name)) return name.family + name.given;
  if (!demote || !name.particle) return join(", ", surname(name), given, name.suffix);
  return join(", ", name.family, join(" ", given, name.particle), name.suffix);
}

function straight(name: AuthorName): string {
  if (isCjkName(name)) return name.family + name.given;
  return join(" ", spaced(name), surname(name), name.suffix);
}

/** "3-4" and "3–4" both print with an en dash; "RM-3420-PR" keeps its hyphens. */
const range = (text: string) => text.replace(/(\d|^[ivxlcdm]+)\s*(?:-+|–|—)\s*(?=[A-Za-z]*\d|[ivxlcdm]+$)/g, "$1–");
export const isMany = (text: string) => /\d\s*[-–,&]\s*\d/.test(text);

/**
 * Page ranges as each style shortens them: MLA keeps two digits of the second
 * number, Chicago follows its table (100–104, 107–8, 321–28, 1087–89).
 */
export function pageRange(pages: string, style: "full" | "mla" | "chicago"): string {
  return pages.replace(
    /([A-Za-z]*)(\d+)\s*(?:-+|–|—)\s*([A-Za-z]*)(\d+)/g,
    (_, prefix: string, first: string, lastPrefix: string, given: string) => {
      const last = given.length < first.length ? first.slice(0, first.length - given.length) + given : given;
      const same = prefix === lastPrefix || !lastPrefix;
      if (style === "full" || !same) return `${prefix}${first}–${same ? prefix : lastPrefix}${last}`;
      if (last.length !== first.length) return `${prefix}${first}–${last}`;
      let shared = 0;
      while (shared < last.length - 1 && first[shared] === last[shared]) shared++;
      let short = last.slice(shared);
      if (style === "mla") short = last.slice(Math.min(shared, Math.max(last.length - 2, 0)));
      else if (first.length < 3 || first.endsWith("00")) short = last;
      else if (last.length - shared > 1 || first[first.length - 2] !== "0") short = last.slice(Math.min(shared, last.length - 2));
      return `${prefix}${first}–${short}`;
    },
  ).replace(/^([ivxlcdm]+)-+(?=[ivxlcdm]+$)/, "$1–");
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const doiUrl = (doi: string) =>
  `https://doi.org/${doi.replace(/[\s"#%<>?[\\\]^`{|}]/g, encodeURIComponent)}`;
const link = ({ doi, url }: Reference) => (doi ? doiUrl(doi) : url);

/** What each style needs beyond the record itself. */
export interface Parts extends Reference {
  /** The journal, proceedings or book the work is part of. */
  container: string;
  /** The series of a book or report. */
  series: string;
  /** Who made the work public: publisher, university, institute or repository. */
  source: string;
  link: string;
}

export function parts(reference: Reference, quotes: readonly [string, string], capitals = false): Parts {
  const { type, venue, publisher } = reference;
  const contained = /article|chapter/.test(type);
  const inSeries = type === "book" || (type === "report" && !!publisher);
  const tidy = (text: string) => typeset(text, quotes);
  const named = (text: string) => (capitals ? headline(tidy(text)) : tidy(text));
  const own = type === "dissertation" || type === "report" ? publisher || venue : venue || publisher;
  return {
    ...reference,
    authors: reference.authors.map((name) => ({
      ...name,
      family: name.family.replace(/'/g, "’"),
      given: name.given.replace(/'/g, "’"),
      particle: name.particle.replace(/'/g, "’"),
    })),
    container: contained ? named(venue) : "",
    series: inSeries ? named(venue) : "",
    source: tidy(contained || inSeries ? publisher : own),
    link: link(reference),
  };
}

/** "p. 5" or "pp. 5–9". */
const labelledPages = (pages: string) => pages && `${/[–,]/.test(pages) ? "pp." : "p."} ${pages}`;
const labelled = (one: string, many: string, text: string) => text && `${isMany(text) ? many : one} ${range(text)}`;
/** "No. 12", but "NBER Working Paper 12" as it is. */
const reportNumber = (label: string, issue: string) => (/^\d/.test(issue) ? `${label} ${range(issue)}` : issue);
const isStandalone = ({ type }: Parts) => /^(?:book|report|dissertation)$/.test(type);
/** An article or chapter that names no journal or book is set as a work of its own. */
const isLoose = ({ type, container }: Parts) => /journal|chapter/.test(type) && !container;
/** Whether a reference sets the title in italics; it puts others in quotation marks, or leaves them plain. */
const isItalic: Record<CitationStyle, (r: Parts) => boolean> = {
  apa: (r) => !r.container,
  mla: (r) => isStandalone(r) || isLoose(r),
  chicago: (r) => (isStandalone(r) && r.type !== "dissertation") || isLoose(r),
  harvard: isStandalone,
};

function apaAuthors({ authors, moreAuthors }: Parts): string {
  const names = authors.map((name) => inverted(name, initials(name, " ")));
  const last = names[names.length - 1] ?? "";
  if (moreAuthors) return join(", ", ...names.slice(0, 19), names.length ? "et al." : "");
  if (names.length > 20) return `${names.slice(0, 19).join(", ")}, … ${last}`;
  return join(", & ", names.slice(0, -1).join(", "), last);
}

function apaDate({ type, volume, pages, date }: Parts, letter: string): string {
  if (!date) return `(n.d.${letter && `-${letter}`})`;
  // Works with no volume or pages to find them by are dated as fully as they can be.
  const exact = type === "other" || (type === "proceedings-article" && !volume && !pages);
  const month = exact && date.month ? `, ${MONTHS[date.month - 1]}` : "";
  return `(${date.year}${letter}${month}${month && date.day ? ` ${date.day}` : ""})`;
}

/** What follows the title in brackets, and the work it is part of. */
function apaPlace(r: Parts): { detail: string; within: string } {
  const pages = pageRange(r.pages, "full");
  const volume = r.volume && `Vol. ${range(r.volume)}`;
  const bracketed = (text: string) => text && `(${text})`;
  switch (r.type) {
    case "book":
      return { detail: bracketed(volume), within: "" };
    case "report":
      return { detail: bracketed(join("; ", reportNumber("No.", r.issue), r.series)), within: "" };
    case "dissertation":
      return { detail: r.link && r.source && `[${r.source}]`, within: "" };
    case "book-chapter": {
      const place = bracketed(join(", ", volume, labelledPages(pages)));
      return r.container
        ? { detail: "", within: join(" ", `In ${italic(r.container)}`, place) }
        : { detail: place, within: "" };
    }
    default: {
      const number = italic(range(r.volume)) + (r.issue && bracketed(range(r.issue)));
      return { detail: "", within: r.container && join(", ", italic(r.container), number, pages) };
    }
  }
}

function apa(reference: Reference, letter: string): string {
  const r = parts(reference, US);
  const authors = apaAuthors(r);
  const date = apaDate(r, letter);
  const { detail, within } = apaPlace(r);
  const text = typeset(r.title, US);
  const title = join(" ", isItalic.apa(r) ? italic(text) : text, detail);
  // An author that published its own work is not named twice.
  const unnamed =
    /article/.test(r.type) || (r.type === "dissertation" && r.link) || r.source === authors;
  return join(
    " ",
    authors ? sentences(authors, date, title) : sentences(title, date),
    sentences(within, unnamed ? "" : r.source),
    r.link,
  );
}

function mlaDate({ type, date }: Parts): string {
  if (!date) return "";
  if (!date.month || /proceedings|chapter|book|dissertation/.test(type)) return date.year;
  const day = type === "journal-article" || !date.day ? "" : String(date.day);
  return join(" ", day, MLA_MONTHS[date.month - 1]!, date.year);
}

function mla(reference: Reference): string {
  const r = parts(reference, US, true);
  const [first, second] = r.authors;
  const lead = first ? inverted(first, spaced(first)) : "";
  const others = r.moreAuthors || r.authors.length > 2 ? "et al." : second ? `and ${straight(second)}` : "";

  const date = mlaDate(r);
  const located = labelledPages(pageRange(r.pages, "mla"));
  const volume = labelled("vol.", "vols.", r.volume);
  const article = [italic(r.container), volume, labelled("no.", "nos.", r.issue), date, located];
  const facts = {
    "journal-article": article,
    "proceedings-article": article,
    "book-chapter": [italic(r.container), volume, r.source, date, located],
    book: [capital(volume), r.source, date],
    report: [capital(reportNumber("no.", r.issue)), r.source, date],
    dissertation: [date],
    preprint: [r.source, date],
    other: [r.source, date],
  }[r.type];
  return sentences(
    join(", ", lead, others),
    isItalic.mla(r) ? italic(headline(typeset(r.title, US))) : quoted(headline(typeset(r.title, US, 1))),
    join(", ", ...facts, r.link),
    r.type === "dissertation" ? r.source : r.series,
  );
}

function chicagoAuthors({ authors, moreAuthors }: Parts): string {
  const names = authors.map((name, i) => (i ? straight(name) : inverted(name, spaced(name), true)));
  if (moreAuthors || names.length > 10) return join(", ", ...names.slice(0, 7), names.length ? "et al." : "");
  return join(", and ", names.slice(0, -1).join(", "), names[names.length - 1] ?? "");
}

/** The sentences between the title and the link. */
function chicagoSource(r: Parts): string[] {
  const { year = "n.d.", month, day } = r.date ?? {};
  const monthYear = join(" ", month ? MONTHS[month - 1]! : "", year);
  const fullDate = month && day ? `${MONTHS[month - 1]} ${day}, ${year}` : monthYear;
  const pages = pageRange(r.pages, "chicago");
  if (r.type === "book-chapter" && r.container) {
    return [`In ${join(", ", italic(r.container), join(":", range(r.volume), pages))}`, join(", ", r.source, year)];
  }
  if (r.container) {
    const serial = join(", ", join(" ", italic(r.container), range(r.volume)), labelled("no.", "nos.", r.issue));
    return [
      r.volume || r.issue
        ? join(": ", `${serial} (${monthYear})`, pages)
        : join(", ", serial, fullDate, pages),
    ];
  }
  const issued = join(", ", r.source, year);
  switch (r.type) {
    case "journal-article":
    case "proceedings-article":
      return [fullDate];
    case "book":
      return [labelled("Vol.", "Vols.", r.volume), r.series, issued];
    case "report":
      return [reportNumber("No.", r.issue), r.series, issued];
    case "book-chapter":
    case "dissertation":
      return [issued];
    default:
      return [join(", ", r.type === "preprint" ? "Preprint" : "", r.source, fullDate)];
  }
}

function chicago(reference: Reference): string {
  const r = parts(reference, US, true);
  const title = isItalic.chicago(r) ? italic(headline(typeset(r.title, US))) : quoted(headline(typeset(r.title, US, 1)));
  return sentences(chicagoAuthors(r), title, ...chicagoSource(r), r.link);
}

function harvardAuthors({ authors, moreAuthors }: Parts): string {
  const names = authors.map((name) => inverted(name, initials(name, "")));
  if (names.length && (moreAuthors || names.length > 3)) return `${names[0]} ${italic("et al.")}`;
  return join(" and ", names.slice(0, -1).join(", "), names[names.length - 1] ?? "");
}

function harvard(reference: Reference, letter: string): string {
  const r = parts(reference, UK);
  const authors = harvardAuthors(r);
  const date = `(${r.date ? r.date.year + letter : join(" ", "no date", letter)})`;
  const text = isItalic.harvard(r) ? italic(typeset(r.title, UK)) : `‘${typeset(r.title, UK, 1)}’`;
  const title = r.type === "preprint" ? `${text} [Preprint]` : text;
  // Without an author, the journal or else the title takes the first place.
  const lead = authors || (r.type === "journal-article" ? italic(r.container) : "");
  const start = lead ? join(" ", lead, date, title) : `${title} ${date}`;
  const available = r.link && `Available at: ${r.link}`;
  const located = labelledPages(pageRange(r.pages, "full"));

  if (r.type === "journal-article") {
    const number = range(r.volume) + (r.issue && `(${range(r.issue)})`);
    return british(join(", ", start, authors ? italic(r.container) : "", number, located), available);
  }
  if (/article|chapter/.test(r.type)) {
    const work = join(lead ? ", " : " ", start, italic(r.container));
    return r.source
      ? british(work, join(", ", r.source, located), available)
      : british(join(", ", work, located), available);
  }
  const series = r.series && r.type === "book" ? `(${r.series})` : "";
  return british(start, r.type === "report" ? r.issue : "", join(" ", r.source, series), available);
}

/**
 * A title in running text, in quotation marks or italics as in the reference.
 * `short` leaves out the subtitle.
 */
export function titleInText(r: Parts, style: CitationStyle, short: boolean): string {
  const [marks, alone] = [style === "harvard" ? UK : US, isItalic[style](r)];
  const text = typeset(r.title, marks, alone ? 0 : 1);
  const full = style === "harvard" ? text : headline(text);
  const [, main = full] = /^([^“”‘]{4,}?)(?::|(?<=[?!]))\s/.exec(full) ?? [];
  const title = short ? main : full;
  return alone ? italic(title) : `${marks[0][0]}${title}${CLOSE}${marks[0][1]}`;
}

/** How many authors each style names before "et al.", given how many there are. */
const NAMED: Record<CitationStyle, (count: number) => number> = {
  apa: (count) => count,
  mla: (count) => (count > 2 ? 1 : count),
  chicago: (count) => (count > 10 ? 7 : count),
  harvard: (count) => (count > 3 ? 1 : count),
};

/** Fixed locale, so the same papers order the same way on every device. */
const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });

/**
 * The order of a reference list: by the names each style prints, a shorter
 * list first, or by title where there are none. Then APA and Harvard go by
 * year and title, MLA and Chicago by title. APA puts undated works first and
 * Harvard last. Never depends on the order the papers arrive in.
 */
export function compareForList(style: CitationStyle): (a: Paper, b: Paper) => number {
  const keys = new Map<Paper, { names: string[]; year: string; title: string }>();
  const key = (paper: Paper) => {
    const known = keys.get(paper);
    if (known) return known;
    const { authors, title, date, type, venue } = toReference(paper);
    const names = authors.slice(0, NAMED[style](authors.length)).map((name) => {
      const own = style === "apa" || style === "mla" ? surname(name) : name.family;
      return join(", ", own, name.given, name.suffix).replace(/^[^\p{L}\p{N}]+/u, "");
    });
    const bare = title.replace(/^[^\p{L}\p{N}]+/u, "");
    const lead = style === "harvard" && type === "journal-article" && venue ? venue : bare;
    const made = { names: names.length ? names : [lead], year: date?.year ?? (style === "apa" ? "" : "9999"), title: bare };
    keys.set(paper, made);
    return made;
  };
  return (a, b) => {
    const [left, right] = [key(a), key(b)];
    for (let i = 0; i < Math.min(left.names.length, right.names.length); i++) {
      const order = collator.compare(left.names[i]!, right.names[i]!);
      if (order) return order;
    }
    const byYear = collator.compare(left.year, right.year);
    const byTitle = collator.compare(left.title, right.title);
    return (
      left.names.length - right.names.length ||
      (style === "apa" || style === "harvard" ? byYear || byTitle : byTitle || byYear) ||
      collator.compare(citationText(a, style), citationText(b, style)) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
    );
  };
}

const FORMATTERS = { apa, mla, chicago, harvard };

/**
 * The reference for one paper. `letter` tells apart works a list would
 * otherwise cite the same way: 2020a, 2020b.
 */
export const citationRuns = (paper: Paper, style: CitationStyle, letter = ""): CitationRun[] =>
  toRuns(FORMATTERS[style](toReference(paper), letter));

/** Splits marked text into runs. */
export function toRuns(marked: string): CitationRun[] {
  return marked
    .replace(/\uE002/g, "")
    .replace(/\uE003/g, "’")
    .split(ON)
    .flatMap((piece, i) => {
      const [text = "", rest = ""] = i ? piece.split(OFF) : ["", piece];
      return [{ text, italic: true }, { text: rest, italic: false }];
    })
    .filter(({ text }) => text);
}

export function citationText(paper: Paper, style: CitationStyle, letter?: string): string {
  return citationRuns(paper, style, letter).map(({ text }) => text).join("");
}
