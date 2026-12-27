/**
 * What the BibTeX and RIS readers have in common: one entry shape, and one way
 * from the fields of a file to the draft of a paper. Anything a file says that
 * the draft cannot hold becomes a note, shown before import and in the receipt.
 */
import type { PaperDraft, PaperNotice } from "../types/database";
import { MORE_AUTHORS } from "./authorName";
import { resolveIdentifier } from "./identifier";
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
export function isoDate(year: string | undefined, month: number, day: number): string | undefined {
  if (!year) return undefined;
  const two = (n: number) => String(n).padStart(2, "0");
  if (!(month >= 1 && month <= 12)) return year;
  return day >= 1 && day <= 31 ? `${year}-${two(month)}-${two(day)}` : `${year}-${two(month)}`;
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

  const page = eprint?.arxivUrl;
  const known = !page || !fields.url || [found, linked].some((id) => id?.doi === eprint.doi);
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
    title: fields.title,
    authors: fields.authors,
    captured_from: fields.source,
    ...present({
      work_type: type,
      publication_date: fields.date,
      venue: fields.venue,
      publisher: fields.publisher,
      ...locators,
      ...identifiers(fields, type === "preprint", notes),
      abstract: paragraphs(fields.abstract ?? "").join("\n\n"),
      citation_key: key,
    }),
  };
  if (dropped.length) notes.push(`Not imported: ${[...new Set(dropped)].join(", ")}.`);
  return { draft, ...(notes.length && { notes }) };
}

/** Gives each entry an id of its own, and says which keys the file repeats. */
export function uniqueIds() {
  const used = new Set<string>();
  const repeated = new Set<string>();
  return {
    take(key: string): Pick<ImportEntry, "id" | "originalId"> {
      let id = key;
      for (let n = 2; used.has(id); n++) id = `${key}-${n}`;
      used.add(id);
      if (id === key) return { id };
      repeated.add(key);
      return { id, originalId: key };
    },
    warnings(): string[] {
      if (!repeated.size) return [];
      const shown = [...repeated].slice(0, 3).map(quoted).join(", ");
      const rest = repeated.size > 3 ? `, and ${repeated.size - 3} more` : "";
      return [`Keys used more than once: ${shown}${rest}. Later entries get a number after the key.`];
    },
  };
}
