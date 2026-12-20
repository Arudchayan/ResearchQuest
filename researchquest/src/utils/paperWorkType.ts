/**
 * Work types a saved paper can carry, and how each is exported.
 *
 * Providers (Crossref) and BibTeX use their own vocabularies; both are folded
 * into this small set when a paper is saved. Records saved before work types
 * existed have no type and export as `@article`, as they always did. Any
 * provider type outside the table below is stored as `other` and exports as
 * `@misc`.
 */
export const PAPER_WORK_TYPES = [
  "journal-article",
  "proceedings-article",
  "book-chapter",
  "book",
  "preprint",
  "dissertation",
  "report",
  "other",
] as const;

export type PaperWorkType = (typeof PAPER_WORK_TYPES)[number];

export const PAPER_WORK_TYPE_LABELS: Record<PaperWorkType, string> = {
  "journal-article": "Journal article",
  "proceedings-article": "Conference paper",
  "book-chapter": "Book chapter",
  book: "Book",
  preprint: "Preprint",
  dissertation: "Thesis or dissertation",
  report: "Report",
  other: "Other",
};

export type BibTeXVenueField = "journal" | "booktitle" | "howpublished";
export type BibTeXPublisherField = "publisher" | "school" | "institution";

interface BibTeXShape {
  entryType: string;
  venueField: BibTeXVenueField;
  publisherField: BibTeXPublisherField;
}

const ARTICLE_SHAPE: BibTeXShape = {
  entryType: "article",
  venueField: "journal",
  publisherField: "publisher",
};

const BIBTEX_SHAPES: Record<PaperWorkType, BibTeXShape> = {
  "journal-article": ARTICLE_SHAPE,
  "proceedings-article": {
    entryType: "inproceedings",
    venueField: "booktitle",
    publisherField: "publisher",
  },
  "book-chapter": {
    entryType: "incollection",
    venueField: "booktitle",
    publisherField: "publisher",
  },
  book: {
    entryType: "book",
    venueField: "howpublished",
    publisherField: "publisher",
  },
  preprint: {
    entryType: "misc",
    venueField: "howpublished",
    publisherField: "publisher",
  },
  dissertation: {
    entryType: "phdthesis",
    venueField: "howpublished",
    publisherField: "school",
  },
  report: {
    entryType: "techreport",
    venueField: "howpublished",
    publisherField: "institution",
  },
  other: {
    entryType: "misc",
    venueField: "howpublished",
    publisherField: "publisher",
  },
};

const PROVIDER_ALIASES: Record<string, PaperWorkType> = {
  article: "journal-article",
  "journal-article": "journal-article",
  "proceedings-article": "proceedings-article",
  "paper-conference": "proceedings-article",
  inproceedings: "proceedings-article",
  conference: "proceedings-article",
  "book-chapter": "book-chapter",
  incollection: "book-chapter",
  inbook: "book-chapter",
  book: "book",
  monograph: "book",
  "edited-book": "book",
  "reference-book": "book",
  "posted-content": "preprint",
  preprint: "preprint",
  dissertation: "dissertation",
  phdthesis: "dissertation",
  mastersthesis: "dissertation",
  thesis: "dissertation",
  report: "report",
  techreport: "report",
};

/**
 * Fold a provider or BibTeX type into a supported work type. Blank input has
 * no type (`undefined`); anything unrecognised becomes `other`.
 */
export function normalizePaperWorkType(
  raw: string | null | undefined,
): PaperWorkType | undefined {
  const key = raw?.trim().toLowerCase().replace(/[\s_]+/g, "-");
  if (!key) return undefined;
  return PROVIDER_ALIASES[key] ?? "other";
}

/** BibTeX entry type and field names for a stored work type (legacy → article). */
export function bibtexShapeForWorkType(
  workType: string | null | undefined,
): BibTeXShape {
  const normalized = normalizePaperWorkType(workType);
  return normalized ? BIBTEX_SHAPES[normalized] : ARTICLE_SHAPE;
}
