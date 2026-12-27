/**
 * What the BibTeX and RIS readers have in common: one entry shape, and one way
 * from the fields of a file to the draft of a paper. Anything a file says that
 * the draft cannot hold becomes a note, shown before import and in the receipt.
 */
import type { PaperDraft, PaperNotice } from "../types/database";
import { MORE_AUTHORS } from "./authorName";
import { resolveIdentifier, type Identifier } from "./identifier";
import { cleanCitationKey, cleanLocator, paragraphs } from "./paperFields";
import { normalizePaperWorkType, PAPER_WORK_TYPE_LABELS } from "./paperWorkType";
import { isValidUrl } from "./security";

/** One row of an import: a file's entry or a looked-up DOI. */
export interface ImportEntry {
  /** Unique in the import. */
  id: string;
  /** The key or identifier as written, where `id` had to differ. */
  originalId?: string;
  draft: PaperDraft;
  /** Why the row cannot be added. */
  problem?: string;
  /** What the row loses, or what to check, when it is added. */
  notes?: string[];
  /** Retractions and corrections a lookup found. */
  notices?: PaperNotice[];
}

export interface ParsedReferences {
  entries: ImportEntry[];
  /** What concerns the file and not one entry. */
  warnings: string[];
}

export interface ImportedFields {
  /** The type as written, or empty when the file gives none. */
  type: string;
  title: string;
  authors: string[];
  /** "2020", "2020-05" or "2020-05-22". */
  date: string | undefined;
  venue?: string;
  publisher?: string;
  volume?: string;
  issue?: string;
  pages?: string;
  doi?: string;
  /** The arXiv page: the DOI and link of a preprint, a second link of anything else. */
  eprint?: string | undefined;
  url?: string;
  abstract?: string;
  /** The citation key, or empty when the file's own is not one. */
  key: string;
  source: "bibtex" | "ris";
}

/** Types that say no more than the work type they are saved as. */
const EXACT_TYPES =
  /^(?:|article|inproceedings|conference|incollection|inbook|book|phdthesis|thesis|techreport|report|preprint|misc)$/;

const quoted = (text: string) => `“${text.length > 60 ? `${text.slice(0, 60)}…` : text}”`;

/** "2020-05-22", up to the first part that is missing or impossible. */
export function isoDate(year: string | undefined, month = 0, day = 0): string | undefined {
  if (!year) return undefined;
  const two = (n: number) => String(n).padStart(2, "0");
  if (!(month >= 1 && month <= 12)) return year;
  const days = new Date(Date.UTC(Number(year), month, 0)).getUTCDate();
  return day >= 1 && day <= days ? `${year}-${two(month)}-${two(day)}` : `${year}-${two(month)}`;
}

/** The start of a written date, with a note when something of it is lost. */
export function leadingDate(text: string, notes: string[]): string | undefined {
  if (!text) return undefined;
  const [all, year, month, day] =
    /^(\d{4})(?:[-/](\d{1,2})(?!\d))?(?:[-/](\d{1,2})(?!\d))?(?:\/|T.*)?(?!\d)/.exec(text) ?? [];
  const date = isoDate(year, Number(month), Number(day));
  if (!date) notes.push(`The date ${quoted(text)} does not start with a four-digit year and is left out.`);
  else if (all !== text || date.split("-").length < [year, month, day].filter(Number).length) {
    notes.push(`Of the date ${quoted(text)} only ${date} is kept.`);
  }
  return date;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** Publishers' files have HTML in titles. A tag without its partner may be what the title is about. */
export function plainText(text: string): string {
  let out = text;
  for (let depth = 0; depth < 3; depth++) {
    out = out.replace(/<(i|b|em|strong|u|sub|sup|sc|scp|span)(?: [^<>]*)?>([^<>]*)<\/\1>/gi, "$2");
  }
  return out.replace(/&(?:#(\d{2,6})|([a-z]{2,4}));/g, (entity, code?: string, name?: string) =>
    code ? String.fromCodePoint(Number(code)) : (ENTITIES[name!] ?? entity),
  );
}

/** Leaves out what is empty, so an absent field stays absent in the draft. */
type Present<T> = { [K in keyof T]?: Exclude<T[K], undefined> };
const present = <T extends object>(fields: T) =>
  Object.fromEntries(Object.entries(fields).filter(([, value]) => value)) as Present<T>;

function webAddress(url: string | undefined, notes: string[]): string | undefined {
  if (!url || isValidUrl(url)) return url;
  notes.push(`${quoted(url)} is not a web address and is left out.`);
  return undefined;
}

/** The arXiv page, unless the file's DOI already leads there. It never leads to one version. */
const arxivPage = (eprint: Identifier | null, doi: Identifier | null) =>
  eprint && (eprint.arxivVersion || eprint.doi !== doi?.doi) ? eprint.arxivUrl : undefined;

/** The DOI and the links, from whichever of the file's fields hold them. */
function identifiers(fields: ImportedFields, isPreprint: boolean, notes: string[]): Partial<PaperDraft> {
  const resolve = (text = "") => resolveIdentifier(text);
  const doi = resolve(fields.doi);
  const eprint = resolve(fields.eprint);
  // The address is often the only place a file gives the DOI.
  const linked = resolve(fields.url);
  const fallback = isPreprint ? (eprint ?? linked) : linked;
  const found = doi ?? (isPreprint || !linked?.arxivUrl ? fallback : null);
  if (fields.doi && !doi) notes.push(`${quoted(fields.doi)} is not a DOI and is left out.`);

  const page = arxivPage(eprint, doi);
  const known = !page || !fields.url || [found, linked].some((id) => id?.doi === eprint?.doi);
  return present({
    doi: found?.doi,
    source_url: webAddress(fields.url || page, notes),
    access_links: known ? undefined : [{ label: "arXiv", url: page }],
  });
}

export function importEntry(
  fields: ImportedFields,
  dropped: readonly string[] = [],
  notes: string[] = [],
): Pick<ImportEntry, "draft" | "notes"> {
  const type = normalizePaperWorkType(fields.type);
  if (type && !EXACT_TYPES.test(fields.type)) {
    notes.push(`Type ${quoted(fields.type)} is saved as ${quoted(PAPER_WORK_TYPE_LABELS[type])}.`);
  }
  if (fields.authors.includes(MORE_AUTHORS)) {
    notes.push("The file names only some of the authors. The list ends in “et al.”.");
  }
  const locators: Partial<PaperDraft> = {};
  for (const name of ["volume", "issue", "pages"] as const) {
    const value = cleanLocator(fields[name]);
    if (value) locators[name] = value;
    if (value?.length === 50 && fields[name]!.trim().length > 50) notes.push(`The ${name} is cut at 50 characters.`);
  }
  const key = cleanCitationKey(fields.key);
  if (fields.key && !key) notes.push(`The key ${quoted(fields.key)} cannot be used in LaTeX and is not kept.`);

  const draft: PaperDraft = {
    title: plainText(fields.title),
    authors: fields.authors,
    captured_from: fields.source,
    ...present({
      work_type: type,
      publication_date: fields.date,
      venue: plainText(fields.venue ?? ""),
      publisher: plainText(fields.publisher ?? ""),
      ...locators,
      ...identifiers(fields, type === "preprint", notes),
      abstract: paragraphs(plainText(fields.abstract ?? "")).join("\n\n"),
      citation_key: key,
    }),
  };
  if (dropped.length) notes.push(`Not imported: ${[...new Set(dropped)].join(", ")}.`);
  return { draft, ...(notes.length && { notes }) };
}

/** Gives each entry an id of its own, and says which keys the file repeats. */
export function uniqueIds() {
  const used = new Set<string>();
  /** The number the next entry with a repeated key gets. */
  const next = new Map<string, number>();
  return {
    take(key: string): Pick<ImportEntry, "id" | "originalId"> {
      let id = key;
      let n = next.get(key) ?? 2;
      while (used.has(id)) id = `${key}-${n++}`;
      used.add(id);
      if (id === key) return { id };
      next.set(key, n);
      return { id, originalId: key };
    },
    warnings(): string[] {
      if (!next.size) return [];
      const shown = [...next.keys()].slice(0, 3).map(quoted).join(", ");
      const rest = next.size > 3 ? `, and ${next.size - 3} more` : "";
      return [`Keys used more than once: ${shown}${rest}. Later entries get a number after the key.`];
    },
  };
}
