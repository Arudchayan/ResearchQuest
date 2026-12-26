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

const italic = (text: string) => text && `${ON}${text}${OFF}`;
const join = (separator: string, ...parts: string[]) => parts.filter(Boolean).join(separator);
/** Closes a sentence that no period, question mark or exclamation mark closes. */
function stop(text: string, british = false): string {
  if (/(^|[.?!][’”\uE001]*)$/.test(text)) return text;
  // American punctuation goes inside a closing quotation mark.
  const [closing] = british ? [""] : (/(?:”’?|‘[^’]*(’”?))\uE001?$/.exec(text) ?? [""]);
  const at = text.length - closing.replace(/^‘[^’]*/, "").length;
  return `${text.slice(0, at)}.${text.slice(at)}`;
}
const sentences = (...parts: string[]) => parts.filter(Boolean).map((part) => stop(part)).join(" ");
const british = (...parts: string[]) => parts.filter(Boolean).map((part) => stop(part, true)).join(" ");

/**
 * Straight quotes to curly ones. Quoted words take the marks their depth asks
 * for, so a quotation inside a quoted title changes from double to single.
 */
function typeset(text: string, [outer, inner]: readonly [string, string], depth = 0): string {
  const chars = [...text];
  const open: string[] = [];
  const word = (char: string | undefined) => !!char && /[\p{L}\p{N}]/u.test(char);
  return chars
    .map((char, i) => {
      const single = /['‘’]/.test(char);
      if (!single && !/["“”]/.test(char)) return char;
      const [before, after] = [chars[i - 1], chars[i + 1]];
      const kind = single ? "'" : '"';
      const marks = () => ((depth + open.length) % 2 ? inner : outer);
      if (single && (word(before) || before === ".") && word(after)) return "’";
      if (open[open.length - 1] === kind && !/[“‘]/.test(char) && before !== " ") {
        open.pop();
        return marks()[1];
      }
      const closer = single ? /\S['’](?![\p{L}\p{N}])/u : /["”]/;
      if (char !== "’" && char !== "”" && !word(before) && closer.test(chars.slice(i + 1).join(""))) {
        const mark = marks()[0];
        open.push(kind);
        return mark;
      }
      return single ? "’" : char;
    })
    .join("");
}

const US = ["“”", "‘’"] as const;
const UK = ["‘’", "“”"] as const;

const MONTHS = "January February March April May June July August September October November December".split(" ");
const MLA_MONTHS = "Jan. Feb. Mar. Apr. May June July Aug. Sept. Oct. Nov. Dec.".split(" ");

/** "J.R.R.", and the "JRR" of PubMed files, to "J. R. R."; full names stay. */
const spaced = (given: string) =>
  given
    .replace(/^\p{Lu}{2,3}$/u, (letters) => [...letters].join(" "))
    .replace(/\.(?=[^\s-])/g, ". ")
    .replace(/(^|[\s-])(\p{Lu})(?=[\s-]|$)/gu, "$1$2.");

/** "Jean-Paul R." to "J.-P. R."; "ibn" and abbreviations such as "Md." stay. */
function initials(given: string, gap: string): string {
  if (!given) return "";
  const words = spaced(given).split(" ");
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
  return join(" ", spaced(name.given), surname(name), name.suffix);
}

/** "3-4" and "3–4" both print with an en dash; "RM-3420-PR" keeps its hyphens. */
const range = (text: string) => text.replace(/(\d|^[ivxlcdm]+)\s*(?:-+|–|—)\s*(?=[A-Za-z]*\d|[ivxlcdm]+$)/g, "$1–");
const isMany = (text: string) => /\d\s*[-–,&]\s*\d/.test(text);

/**
 * Page ranges as each style shortens them: MLA keeps two digits of the second
 * number, Chicago follows its table (100–104, 107–8, 321–28, 1087–89).
 */
function pageRange(pages: string, style: "full" | "mla" | "chicago"): string {
  return pages.replace(
    /([A-Za-z]*)(\d+)\s*(?:-+|–|—)\s*([A-Za-z]*)(\d+)/g,
    (_, prefix: string, first: string, lastPrefix: string, given: string) => {
      const last = given.length < first.length ? first.slice(0, first.length - given.length) + given : given;
      const same = prefix === lastPrefix || !lastPrefix;
      if (style === "full" || !same || last.length !== first.length) {
        return `${prefix}${first}–${same ? prefix : lastPrefix}${last}`;
      }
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
interface Parts extends Reference {
  /** The journal, proceedings or book the work is part of. */
  container: string;
  /** The series of a book or report. */
  series: string;
  /** Who made the work public: publisher, university, institute or repository. */
  source: string;
  link: string;
}

function parts(reference: Reference, quotes: readonly [string, string]): Parts {
  const { type, venue, publisher } = reference;
  const contained = /article|chapter/.test(type);
  const inSeries = type === "book" || (type === "report" && !!publisher);
  const tidy = (text: string) => typeset(text, quotes);
  const own = type === "dissertation" || type === "report" ? publisher || venue : venue || publisher;
  return {
    ...reference,
    authors: reference.authors.map((name) => ({
      ...name,
      family: name.family.replace(/'/g, "’"),
      given: name.given.replace(/'/g, "’"),
      particle: name.particle.replace(/'/g, "’"),
    })),
    container: contained ? tidy(venue) : "",
    series: inSeries ? tidy(venue) : "",
    source: tidy(contained || inSeries ? publisher : own),
    link: link(reference),
  };
}

function apa(reference: Reference, letter: string): string {
  const r = parts(reference, US);
  const names = r.authors.map((name) => inverted(name, initials(name.given, " ")));
  const last = names[names.length - 1] ?? "";
  const authors = r.moreAuthors
    ? join(", ", ...names.slice(0, 19), names.length ? "et al." : "")
    : names.length > 20
      ? `${names.slice(0, 19).join(", ")}, … ${last}`
      : join(", & ", names.slice(0, -1).join(", "), last);

  const alone = !r.container;
  const { year, month, day } = r.date ?? {};
  // Works with no volume or pages to find them by are dated as fully as they can be.
  const dated = r.type === "other" || (r.type === "proceedings-article" && !r.volume && !r.pages);
  const exact = dated && month ? `, ${MONTHS[month - 1]}${day ? ` ${day}` : ""}` : "";
  const date = year ? `(${year}${letter}${exact})` : `(n.d.${letter && `-${letter}`})`;

  const pages = pageRange(r.pages, "full");
  const labelled = pages && `${/[–,]/.test(pages) ? "pp." : "p."} ${pages}`;
  const volume = r.volume && `Vol. ${range(r.volume)}`;
  const number = r.issue && (/^\d/.test(r.issue) ? `No. ${r.issue}` : r.issue);
  const text = typeset(r.title, US);
  let title = alone ? italic(text) : text;
  let source = "";
  if (r.type === "book") title = join(" ", title, volume && `(${volume})`);
  else if (r.type === "report") title = join(" ", title, (number || r.series) && `(${join("; ", number, r.series)})`);
  else if (r.type === "dissertation" && r.link) title = join(" ", title, r.source && `[${r.source}]`);
  else if (r.type === "book-chapter") {
    const place = join(", ", volume, labelled);
    const where = place && ` (${place})`;
    if (alone) title += where;
    else source = `In ${italic(r.container)}${where}`;
  } else if (!alone) {
    source = join(", ", italic(r.container), italic(range(r.volume)) + (r.issue && `(${range(r.issue)})`), pages);
  }
  const publisher = /article/.test(r.type) || (r.type === "dissertation" && r.link) ? "" : r.source;
  const own = publisher === names.join() ? "" : publisher;
  return join(" ", authors ? sentences(authors, date, title) : sentences(title, date), sentences(source, own), r.link);
}

function mla(reference: Reference): string {
  const r = parts(reference, US);
  const [first, second] = r.authors;
  const lead = first ? inverted(first, spaced(first.given)) : "";
  const others = r.moreAuthors || r.authors.length > 2 ? "et al." : second ? `and ${straight(second)}` : "";

  const standalone = /^(?:book|report|dissertation)$/.test(r.type) || (/journal|chapter/.test(r.type) && !r.container);
  const { year = "", month, day } = r.date ?? {};
  const named = month ? MLA_MONTHS[month - 1]! : "";
  const date = /proceedings|chapter|book|dissertation/.test(r.type)
    ? year
    : join(" ", r.type === "journal-article" || !day ? "" : String(day), named, year);
  const pages = pageRange(r.pages, "mla");
  const located = pages && `${/[–,]/.test(pages) ? "pp." : "p."} ${pages}`;
  const volume = r.volume && `${isMany(r.volume) ? "vols." : "vol."} ${range(r.volume)}`;
  const number = r.issue && `${isMany(r.issue) ? "nos." : "no."} ${range(r.issue)}`;
  const report = r.issue && (/^\d/.test(r.issue) ? number : r.issue);

  const title = standalone ? italic(typeset(r.title, US)) : `“${stop(typeset(r.title, US, 1))}”`;
  const facts = {
    "journal-article": [italic(r.container), volume, number, date, located],
    "proceedings-article": [italic(r.container), volume, number, date, located],
    "book-chapter": [italic(r.container), volume, r.source, date, located],
    book: [capital(volume), r.source, date],
    report: [capital(report), r.source, date],
    dissertation: [date],
    preprint: [r.source, date],
    other: [r.source, date],
  }[r.type];
  return sentences(
    join(", ", lead, others),
    title,
    join(", ", ...facts, r.link),
    r.type === "dissertation" ? r.source : r.series,
  );
}

function chicago(reference: Reference): string {
  const r = parts(reference, US);
  const names = r.authors.map((name, i) =>
    i ? straight(name) : inverted(name, spaced(name.given), true),
  );
  const last = names[names.length - 1] ?? "";
  const authors = r.moreAuthors || names.length > 10
    ? join(", ", ...names.slice(0, 7), names.length ? "et al." : "")
    : join(", and ", names.slice(0, -1).join(", "), last);

  const text = typeset(r.title, US);
  const standalone = r.type === "book" || r.type === "report" || (/journal|chapter/.test(r.type) && !r.container);
  const title = standalone ? italic(text) : `“${stop(typeset(r.title, US, 1))}”`;
  const { year = "n.d.", month, day } = r.date ?? {};
  const named = month ? MONTHS[month - 1]! : "";
  const monthYear = join(" ", named, year);
  const fullDate = named && day ? `${named} ${day}, ${year}` : monthYear;
  const pages = pageRange(r.pages, "chicago");
  const volume = r.volume && `${isMany(r.volume) ? "Vols." : "Vol."} ${range(r.volume)}`;
  const number = r.issue && `${isMany(r.issue) ? "nos." : "no."} ${range(r.issue)}`;
  const report = r.issue && (/^\d/.test(r.issue) ? `No. ${r.issue}` : r.issue);

  let source: string[];
  if (r.type === "book-chapter" && r.container) {
    const place = join(":", range(r.volume), pages);
    source = [`In ${join(", ", italic(r.container), place)}`, join(", ", r.source, year)];
  } else if (r.container) {
    const serial = join(", ", join(" ", italic(r.container), range(r.volume)), number);
    source = [
      r.volume || r.issue
        ? join(": ", `${serial} (${monthYear})`, pages)
        : join(", ", serial, fullDate, pages),
    ];
  } else if (/article/.test(r.type)) {
    source = [fullDate];
  } else if (standalone) {
    source = [r.type === "book" ? volume : "", r.type === "report" ? report : "", r.series, join(", ", r.source, year)];
  } else {
    source = [join(", ", r.type === "preprint" ? "Preprint" : "", r.source, r.type === "dissertation" ? year : fullDate)];
  }
  return sentences(authors, title, ...source, r.link);
}

function harvard(reference: Reference, letter: string): string {
  const r = parts(reference, UK);
  const names = r.authors.map((name) => inverted(name, initials(name.given, "")));
  const last = names[names.length - 1] ?? "";
  const authors = names.length && (r.moreAuthors || names.length > 3)
    ? `${names[0]} ${italic("et al.")}`
    : join(" and ", names.slice(0, -1).join(", "), last);
  const date = `(${r.date ? r.date.year + letter : join(" ", "no date", letter)})`;

  const standalone = /^(?:book|report|dissertation)$/.test(r.type);
  const title = standalone ? italic(typeset(r.title, UK)) : `‘${typeset(r.title, UK, 1)}’`;
  const pages = pageRange(r.pages, "full");
  const located = pages && `${/[–,]/.test(pages) ? "pp." : "p."} ${pages}`;
  const number = range(r.volume) + (r.issue && `(${range(r.issue)})`);
  // Without an author, the journal or else the title takes the first place.
  const lead = authors || (r.type === "journal-article" ? italic(r.container) : "");
  const opening = lead
    ? [lead, date, r.type === "preprint" ? `${title} [Preprint]` : title]
    : [r.type === "preprint" ? `${title} [Preprint]` : title, date];
  const start = opening.join(" ");
  const available = r.link && `Available at: ${r.link}`;

  if (r.type === "journal-article") {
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
export function citationRuns(paper: Paper, style: CitationStyle, letter = ""): CitationRun[] {
  return FORMATTERS[style](toReference(paper), letter)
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
