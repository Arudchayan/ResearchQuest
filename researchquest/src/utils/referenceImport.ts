/**
 * What the BibTeX and RIS readers have in common: one entry shape, and one way
 * from the fields of a file to the draft of a paper. Anything a file says that
 * the draft cannot hold becomes a note, shown before import and in the receipt.
 */
import type { PaperDraft } from "../types/database";
import { MORE_AUTHORS } from "./authorName";
import { resolveIdentifier } from "./identifier";
import { cleanCitationKey, cleanLocator } from "./paperFields";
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
  date?: string;
  venue?: string;
  publisher?: string;
  volume?: string;
  issue?: string;
  pages?: string;
  doi?: string;
  /** The arXiv page: the DOI and link of a preprint, a second link of anything else. */
  eprint?: string;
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

/** One paragraph per blank line, each on one line. */
const paragraphs = (text: string) =>
  text.split(/\n\s*\n/).map((part) => part.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n\n");

export function importEntry(
  fields: ImportedFields,
  dropped: readonly string[] = [],
  notes: string[] = [],
): Pick<ImportEntry, "draft" | "notes"> {
  const draft: PaperDraft = {
    title: fields.title,
    authors: fields.authors,
    captured_from: fields.source,
  };
  const lost = new Set(dropped);

  const type = normalizePaperWorkType(fields.type);
  if (type) draft.work_type = type;
  if (type && !EXACT_TYPES.test(fields.type)) {
    notes.push(`Type ${quoted(fields.type)} is saved as ${quoted(PAPER_WORK_TYPE_LABELS[type])}.`);
  }
  if (fields.authors.includes(MORE_AUTHORS)) {
    notes.push("The file names only some of the authors. The list ends in “et al.”.");
  }
  if (fields.date) draft.publication_date = fields.date;
  if (fields.venue) draft.venue = fields.venue;
  if (fields.publisher) draft.publisher = fields.publisher;

  for (const name of ["volume", "issue", "pages"] as const) {
    const value = cleanLocator(fields[name]);
    if (value) draft[name] = value;
    if (value?.length === 50 && fields[name]!.trim().length > 50) notes.push(`The ${name} is cut at 50 characters.`);
  }

  const doi = resolveIdentifier(fields.doi ?? "");
  const eprint = resolveIdentifier(fields.eprint ?? "");
  // The address is often the only place a file gives the DOI.
  const linked = resolveIdentifier(fields.url ?? "");
  const found = doi ?? (type === "preprint" ? (eprint ?? linked) : linked?.arxivUrl ? null : linked);
  if (found) draft.doi = found.doi;
  if (fields.doi && !doi) notes.push(`${quoted(fields.doi)} is not a DOI and is left out.`);
  const url = fields.url || eprint?.arxivUrl;
  if (url && isValidUrl(url)) draft.source_url = url;
  else if (url) notes.push(`${quoted(url)} is not a web address and is left out.`);
  if (eprint?.arxivUrl && ![found?.doi, linked?.doi].includes(eprint.doi) && fields.url) {
    draft.access_links = [{ label: "arXiv", url: eprint.arxivUrl }];
  }

  const abstract = paragraphs(fields.abstract ?? "");
  if (abstract) draft.abstract = abstract;
  const key = cleanCitationKey(fields.key);
  if (key) draft.citation_key = key;
  else if (fields.key) notes.push(`The key ${quoted(fields.key)} cannot be used in LaTeX and is not kept.`);

  if (lost.size) notes.push(`Not imported: ${[...lost].join(", ")}.`);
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
