/**
 * Work types a saved paper can carry, and how each is exported.
 *
 * Providers (Crossref) and BibTeX use their own vocabularies; both are folded
 * into this small set when a paper is saved. Records saved before work types
 * existed have no type and count as journal articles. Any provider type outside
 * the table below is stored as `other` and exports as `@misc`.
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

type BibTeXVenueField = "journal" | "booktitle" | "series" | "howpublished";
type BibTeXPublisherField = "publisher" | "school" | "institution";

interface BibTeXShape {
  entryType: string;
  venueField: BibTeXVenueField;
  publisherField: BibTeXPublisherField;
}

/** The BibTeX entry type and fields each work type is written to. */
export const BIBTEX_SHAPES: Record<PaperWorkType, BibTeXShape> = {
  "journal-article": {
    entryType: "article",
    venueField: "journal",
    publisherField: "publisher",
  },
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
    venueField: "series",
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
    venueField: "series",
    publisherField: "institution",
  },
  other: {
    entryType: "misc",
    venueField: "howpublished",
    publisherField: "publisher",
  },
};

/** Provider, BibTeX and biblatex names for each work type. */
const ALIASES: Record<Exclude<PaperWorkType, "other">, string> = {
  "journal-article": "article",
  "proceedings-article": "paper-conference inproceedings conference",
  "book-chapter": "incollection inbook bookinbook suppbook suppcollection inreference",
  book: "monograph edited-book reference-book mvbook collection mvcollection proceedings mvproceedings",
  preprint: "posted-content",
  dissertation: "phdthesis mastersthesis thesis",
  report: "techreport",
};

const WORK_TYPES = new Map(
  Object.entries(ALIASES).flatMap(([type, aliases]) =>
    [type, ...aliases.split(" ")].map((name): [string, PaperWorkType] => [name, type as PaperWorkType]),
  ),
);

/**
 * Fold a provider or BibTeX type into a supported work type. Blank input has
 * no type (`undefined`); anything unrecognised becomes `other`.
 */
export function normalizePaperWorkType(
  raw: string | null | undefined,
): PaperWorkType | undefined {
  const key = raw?.trim().toLowerCase().replace(/[\s_]+/g, "-");
  if (!key) return undefined;
  return WORK_TYPES.get(key) ?? "other";
}
