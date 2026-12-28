import type { CrossrefPaper, Paper } from "../types/database";
import { extractYear } from "./citation";
import { isValidUrl } from "./security";
import {
  PAPER_WORK_TYPE_LABELS,
  normalizePaperWorkType,
} from "./paperWorkType";

export type PaperRefreshField =
  | "title"
  | "authors"
  | "abstract"
  | "publication_date"
  | "venue"
  | "publisher"
  | "volume"
  | "issue"
  | "pages"
  | "work_type"
  | "source_url";

export interface PaperRefreshChange {
  field: PaperRefreshField;
  label: string;
  /** What the saved record has now (empty string when blank). */
  current: string;
  /** What the provider reports. */
  incoming: string;
  /** Patch that applies this change. */
  patch: Partial<Paper>;
  /** Fill-ins start checked; replacements of existing values start unchecked. */
  defaultSelected: boolean;
}

const WORK_TYPE_PLACEHOLDER = "";

function workTypeLabel(value: string | null | undefined): string {
  const normalized = normalizePaperWorkType(value);
  return normalized ? PAPER_WORK_TYPE_LABELS[normalized] : WORK_TYPE_PLACEHOLDER;
}

function same(a: string, b: string): boolean {
  return a.trim().replace(/\s+/g, " ") === b.trim().replace(/\s+/g, " ");
}

type Candidate = Omit<PaperRefreshChange, "defaultSelected">;

const PUBLICATION_FIELDS: ReadonlySet<PaperRefreshField> = new Set(["venue", "publisher", "work_type"]);
const PREPRINT_VENUE = /arxiv|preprint|rxiv/i;

/**
 * A preprint record describes the preprint, so it must not be pre-selected over
 * where a saved paper was published, even to fill a blank beside the venue.
 */
function preprintOverPublished(paper: Paper, incoming: CrossrefPaper): boolean {
  if (normalizePaperWorkType(incoming.type) !== "preprint" && !/^10\.48550\//.test(incoming.doi ?? "")) return false;
  const venue = paper.venue?.trim() ?? "";
  const type = normalizePaperWorkType(paper.work_type);
  return venue ? !PREPRINT_VENUE.test(venue) : Boolean(type) && type !== "preprint";
}

function yearCandidate(paper: Paper, incoming: CrossrefPaper): Candidate[] {
  const year = incoming.publicationDate?.toString() ?? "";
  if (!/^\d{4}$/.test(year)) return [];
  const currentYear = extractYear(paper.publication_date);
  return [
    {
      field: "publication_date",
      label: "Publication year",
      current: currentYear === "n.d." ? "" : currentYear,
      incoming: year,
      patch: {
        publication_date:
          incoming.publicationDateText?.startsWith(year) ? incoming.publicationDateText : year,
      },
    },
  ];
}

function workTypeCandidate(paper: Paper, incoming: CrossrefPaper): Candidate[] {
  const workType = normalizePaperWorkType(incoming.type);
  if (!workType) return [];
  return [
    {
      field: "work_type",
      label: "Type",
      current: workTypeLabel(paper.work_type),
      incoming: workTypeLabel(workType),
      patch: { work_type: workType },
    },
  ];
}

function sourceUrlCandidate(paper: Paper, incoming: CrossrefPaper): Candidate[] {
  const url = incoming.sourceUrl?.trim() ?? "";
  if (!url || !isValidUrl(url)) return [];
  return [
    {
      field: "source_url",
      label: "Source URL",
      current: paper.source_url ?? "",
      incoming: url,
      patch: { source_url: url },
    },
  ];
}

const LOCATORS = [["volume", "Volume"], ["issue", "Issue"], ["pages", "Pages"]] as const;

function locatorCandidates(paper: Paper, incoming: CrossrefPaper): Candidate[] {
  return LOCATORS.map(([field, label]) => {
    const next = incoming[field]?.trim() ?? "";
    return { field, label, current: paper[field] ?? "", incoming: next, patch: { [field]: next } };
  });
}

function textCandidate(
  field: PaperRefreshField,
  label: string,
  current: string,
  next: string,
  patch: Partial<Paper>,
): Candidate[] {
  return [{ field, label, current, incoming: next, patch }];
}

/**
 * Compare a saved paper with a fresh provider record. Only fields the provider
 * actually supplies and that differ from the saved value are listed, so a
 * refresh can never blank a curated value. Applying is up to the caller: merge
 * the `patch` of just the changes the user checked.
 */
export function buildPaperRefreshChanges(
  paper: Paper,
  incoming: CrossrefPaper,
): PaperRefreshChange[] {
  const title = incoming.title?.trim() ?? "";
  const authors = Array.isArray(incoming.authors) ? incoming.authors : [];
  const abstract = incoming.abstract?.trim() ?? "";
  const venue = incoming.containerTitle?.trim() ?? "";
  const publisher = incoming.publisher?.trim() ?? "";

  const candidates: Candidate[] = [
    ...(title === "Untitled"
      ? []
      : textCandidate("title", "Title", paper.title, title, { title })),
    ...textCandidate("authors", "Authors", paper.authors.join(", "), authors.join(", "), { authors }),
    ...textCandidate("abstract", "Abstract", paper.abstract ?? "", abstract, { abstract }),
    ...yearCandidate(paper, incoming),
    ...textCandidate("venue", "Venue", paper.venue ?? "", venue, { venue }),
    ...textCandidate("publisher", "Publisher", paper.publisher ?? "", publisher, { publisher }),
    ...locatorCandidates(paper, incoming),
    ...workTypeCandidate(paper, incoming),
    ...sourceUrlCandidate(paper, incoming),
  ];

  const keepPublication = preprintOverPublished(paper, incoming);
  return candidates
    .filter((c) => c.incoming.trim() && !same(c.current, c.incoming))
    .map((c) => ({
      ...c,
      defaultSelected: !c.current.trim() && !(keepPublication && PUBLICATION_FIELDS.has(c.field)),
    }));
}
