/**
 * Citations in running text, for works that share one reference list: in
 * parentheses in APA, MLA and Harvard, and as a shortened note in Chicago,
 * which is all a note needs beside a full bibliography.
 *
 * What the names, year and letter say here leads to one entry of
 * `convertPapersToReferences`. `test/fixtures/citations.json` holds the output
 * of the official CSL styles and the reasons for the few differences.
 */
import type { Paper } from "../types/database";
import { surname } from "./authorName";
import {
  comma, initials, isMany, italic, join, pageRange, parts, stop, titleInText, toRuns,
  type CitationRun, type CitationStyle, type Parts,
} from "./citation";
import { letteredList } from "./paperBibliography";
import { toReference } from "./reference";

/** Chicago cites in notes; the others in the text itself. */
export const citesInNotes = (style: CitationStyle): boolean => style === "chicago";

interface Work extends Parts {
  letter: string;
  /** What precedes the first surname to tell two people apart. */
  given: string;
  /** How many names stand before "et al.". */
  shown: number;
  /** The title follows the names. */
  titled: boolean;
  /** The title keeps its subtitle. */
  full: boolean;
}

/** Up to this many authors are all named; "et al." follows the first of more. */
const NAMED: Record<CitationStyle, number> = { apa: 2, mla: 2, chicago: 3, harvard: 3 };

function namesInText({ authors, moreAuthors, given, shown }: Work, style: CitationStyle): string {
  const names = authors.map((name, i) => (i ? surname(name) : join(" ", given, surname(name))));
  // "Et al." is plural, so it never stands for one person.
  if (!moreAuthors && (names.length <= NAMED[style] || names.length - shown < 2)) {
    const and = style === "apa" ? " & " : " and ";
    const last = names.pop() ?? "";
    return names.length > 1 && style !== "harvard" ? `${names.join(", ")},${and}${last}` : join(and, names.join(", "), last);
  }
  const others = style === "harvard" ? italic("et al.") : "et al.";
  return `${names.slice(0, shown).join(", ")}${shown > 1 ? "," : ""} ${others}`;
}

/** The names, or what stands in their place in the list. */
function leadOf(work: Work, style: CitationStyle): string {
  if (work.authors.length) return namesInText(work, style);
  if (style === "harvard" && work.type === "journal-article" && work.container) return italic(work.container);
  return titleInText(work, style, !work.full);
}

function yearOf({ date, letter }: Work, style: CitationStyle): string {
  if (style === "mla" || style === "chicago") return "";
  if (date) return date.year + letter;
  return style === "apa" ? join("-", "n.d.", letter) : join(" ", "no date", letter);
}

/** The works of each group that a reader could not tell apart. */
function alike(works: Work[], key: (work: Work) => string): Work[][] {
  const groups = new Map<string, Work[]>();
  for (const work of works) groups.set(key(work), [...(groups.get(key(work)) ?? []), work]);
  return [...groups.values()].filter((group) => group.length > 1);
}

/** "J. Smith" and "A. Smith"; in MLA also "Amy Yon" and "Anna Yon". */
function tellPeopleApart(works: Work[], style: CitationStyle) {
  const named = works.filter(({ authors }) => authors.length);
  // APA does so for any two first authors of one surname, others where the citations would match.
  const groups = alike(named, (work) =>
    style === "apa" ? surname(work.authors[0]!) : namesInText(work, style) + yearOf({ ...work, letter: "" }, style));
  for (const group of groups) {
    const short = group.map(({ authors }) => initials(authors[0]!, " "));
    const whole = group.map(({ authors }) => authors[0]!.given).filter((given) => /\p{Ll}/u.test(given));
    const byInitials = new Set(short).size > 1;
    const byName = style === "mla" && new Set(whole).size > new Set(short).size;
    if (byInitials || byName) group.forEach((work, i) => { work.given = byName ? work.authors[0]!.given : short[i]!; });
  }
}

/** Names more authors where "Kim et al." would mean two lists of them. */
function tellTeamsApart(works: Work[], style: CitationStyle) {
  const team = ({ authors }: Work, count = authors.length) => authors.slice(0, count).map(surname).join("|");
  const groups = alike(works.filter(({ authors }) => authors.length), (work) => namesInText(work, style) + yearOf(work, style));
  for (const group of groups) {
    for (const work of group) {
      const rivals = group.filter((other) => team(other) !== team(work));
      while (work.shown < work.authors.length && rivals.some((other) => team(other, work.shown) === team(work, work.shown))) work.shown += 1;
    }
  }
}

function readWorks(papers: Paper[], style: CitationStyle): Map<string, Work> {
  const quotes = style === "harvard" ? ["‘’", "“”"] as const : ["“”", "‘’"] as const;
  const entries = letteredList(papers, style).map(({ paper, letter }): [string, Work] => [paper.id, {
    ...parts(toReference(paper), quotes), letter, given: "", shown: 1, titled: citesInNotes(style), full: false,
  }]);
  const works = entries.map(([, work]) => work);
  if (!citesInNotes(style)) {
    tellPeopleApart(works, style);
    tellTeamsApart(works, style);
  }
  if (style === "mla") for (const work of alike(works, (one) => leadOf(one, style)).flat()) work.titled = true;
  const whole = (work: Work) => leadOf(work, style) + yearOf(work, style) + (work.titled ? titleInText(work, style, true) : "");
  for (const work of alike(works, whole).flat()) work.full = true;
  return new Map(entries);
}

const PLACES = [
  { is: /^(?:pp?\.?|pages?)(?=[\s\d])\s*/i, labels: { apa: ["p.", "pp."], mla: ["", ""], chicago: ["", ""], harvard: ["p.", "pp."] } },
  { is: /^(?:sections?|sects?\.?|secs?\.?|§§?)\s*/i, labels: { apa: ["Section", "Sections"], mla: ["sec.", "secs."], chicago: ["sec.", "secs."], harvard: ["sect.", "sects"] } },
  { is: /^(?:chapters?|chaps?\.?|chs?\.?)\s*/i, labels: { apa: ["Chapter", "Chapters"], mla: ["ch.", "chs."], chicago: ["chap.", "chaps."], harvard: ["ch.", "chs"] } },
] as const;
const NUMBERS = /^[a-z]?\d+(?:\.\d+)*[a-z]?(?:\s*[-,&]\s*[a-z]?\d+(?:\.\d+)*[a-z]?)*$/i;
const ROMAN = /^(?=.)m*(?:c[md]|d?c*)(?:x[cl]|l?x*)(?:i[xv]|v?i*)(?:-[ivxlcdm]+)?$/;

/** What the user wrote, as the style writes pages, sections and chapters; anything else as it is. */
function placeInText(place: string, style: CitationStyle): { text: string; isPage: boolean } {
  const text = place.trim().replace(/\s+/g, " ");
  const named = PLACES.find(({ is }) => is.test(text));
  const numbers = (named ? text.replace(named.is, "") : text).replace(/\s*[-–—]+\s*/g, "-");
  if (!NUMBERS.test(numbers) && !ROMAN.test(numbers)) return { text, isPage: false };
  const { labels } = named ?? PLACES[0];
  const isPage = !named || named === PLACES[0];
  const label = labels[style][isMany(numbers) || /^[ivxlcdm]+-/.test(numbers) ? 1 : 0];
  const written = pageRange(numbers, isPage && (style === "mla" || style === "chicago") ? style : "full");
  return { text: join(" ", label, written), isPage };
}

/** Cites one of `papers`, at a place in it if one is given. */
export function inTextCitations(papers: Paper[], style: CitationStyle): (paper: Paper, place?: string) => CitationRun[] {
  const works = readWorks(papers, style);
  const british = style === "harvard";
  const listed = (...items: string[]) => items.filter(Boolean).reduce((text, item) => `${comma(text, british)} ${item}`);
  return (paper, place = "") => {
    const work = works.get(paper.id);
    if (!work) return [];
    const { text, isPage } = placeInText(place, style);
    const lead = leadOf(work, style);
    const title = work.titled && work.authors.length ? titleInText(work, style, !work.full) : "";
    if (style === "chicago") {
      const volume = isPage && work.type === "book" ? work.volume : "";
      return toRuns(stop(listed(lead, title, join(":", text && volume, text))));
    }
    if (style === "mla" && isPage) return toRuns(`(${join(" ", listed(lead, title), text)})`);
    return toRuns(`(${listed(lead, title, yearOf(work, style), text)})`);
  };
}
