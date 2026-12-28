/**
 * The optional paper details added after the base schema: publication locators,
 * the imported citation key, reading position, capture source and access links.
 */
import type { AccessLink, Paper, PaperDraft } from "../types/database";

/** Columns a database that is not migrated yet does not have. */
const LATER_COLUMNS = [
  "volume",
  "issue",
  "pages",
  "citation_key",
  "reading_position",
  "captured_from",
  "access_links",
] as const;

/** Capture sources and how each reads after "Added to Library". */
export const CAPTURE_SOURCES = {
  manual: "entered by hand",
  crossref: "from Crossref",
  datacite: "from DataCite",
  bibtex: "from a BibTeX file",
  ris: "from a RIS file",
  "deep-research": "from Deep Research",
} as const;

/** The phrase for a stored source; undefined for none or an unknown one. */
export const captureSource = (value: string | null | undefined): string | undefined =>
  Object.entries(CAPTURE_SOURCES).find(([source]) => source === value)?.[1];

/** The paragraphs of an abstract, which blank lines separate, each on one line. */
export const paragraphs = (text: string): string[] =>
  text.split(/\n\s*\n/).map((part) => part.replace(/\s+/g, " ").trim()).filter(Boolean);

export const MAX_ACCESS_LINKS = 10;

/** A volume, issue or page range on one line; page dashes become "-". */
export function cleanLocator(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  return value.replace(/\s*(?:-+|–|—)\s*/g, "-").replace(/\s+/g, " ").trim().slice(0, 50) || undefined;
}

export function cleanCitationKey(value: unknown): string | undefined {
  const key = typeof value === "string" ? value.trim() : "";
  return /^[^\s,{}\\]{1,200}$/.test(key) ? key : undefined;
}

/**
 * "14", "p. 14 of 32", "14/32" or "45%" as stored; null for blank and
 * undefined for anything else.
 */
export function parseReadingPosition(input: string): string | null | undefined {
  const text = input.trim();
  if (!text) return null;
  const percent = /^(\d{1,3})\s*%$/.exec(text);
  if (percent) return Number(percent[1]) <= 100 ? `${Number(percent[1])}%` : undefined;
  const page = /^(?:p(?:age|\.)?\s*)?(\d{1,6})(?:\s*(?:of|\/)\s*(\d{1,6}))?$/i.exec(text);
  if (!page) return undefined;
  const at = Number(page[1]);
  if (page[2] === undefined) return String(at);
  const total = Number(page[2]);
  return total > 0 && at <= total ? `${at} of ${total}` : undefined;
}

/** How far through the work a position is, when it says. */
export function positionPercent(position: string | null | undefined): number | null {
  const percent = /^(\d+)%$/.exec(position ?? "");
  if (percent) return Number(percent[1]);
  const page = /^(\d+) of (\d+)$/.exec(position ?? "");
  return page ? Math.round((Number(page[1]) / Number(page[2])) * 100) : null;
}

const isWebUrl = (url: string) => /^https?:\/\/[^\s/]\S*$/i.test(url) && url.length <= 2048;

/** Only well-formed web links, at most ten; null when none are left. */
export function cleanAccessLinks(value: unknown): AccessLink[] | null {
  if (!Array.isArray(value)) return null;
  const links = value.flatMap((item: Partial<AccessLink> | null) => {
    const url = typeof item?.url === "string" ? item.url.trim() : "";
    if (!isWebUrl(url)) return [];
    const label = typeof item?.label === "string" ? item.label.trim().slice(0, 60) : "";
    return [{ label: label || "Link", url }];
  });
  return links.length ? links.slice(0, MAX_ACCESS_LINKS) : null;
}

export const accessLinksText = (links: unknown): string =>
  (cleanAccessLinks(links) ?? []).map(({ label, url }) => `${label} ${url}`).join("\n");

/** One link per line: an optional label, then the address. */
export function parseAccessLinks(text: string): { links: AccessLink[] | null; error?: string } {
  const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
  if (lines.length > MAX_ACCESS_LINKS) {
    return { links: null, error: `Keep at most ${MAX_ACCESS_LINKS} links.` };
  }
  const links: AccessLink[] = [];
  for (const line of lines) {
    const [, label = "", url = ""] = /^(?:(.*?)\s+)?(\S+)$/.exec(line)!;
    if (!isWebUrl(url)) {
      return { links: null, error: `End each line with an http(s) address: “${line.slice(0, 60)}”` };
    }
    links.push({ label: label.replace(/\s*[:|]$/, "").slice(0, 60) || "Link", url });
  }
  return { links: links.length ? links : null };
}

/** Trim the optional details of a draft into what is stored. */
export function cleanLaterFields(draft: Partial<PaperDraft>): Partial<Paper> {
  const fields = {
    volume: cleanLocator(draft.volume),
    issue: cleanLocator(draft.issue),
    pages: cleanLocator(draft.pages),
    citation_key: cleanCitationKey(draft.citation_key),
    reading_position: parseReadingPosition(draft.reading_position ?? "") ?? undefined,
    captured_from: captureSource(draft.captured_from) ? draft.captured_from : undefined,
    access_links: cleanAccessLinks(draft.access_links) ?? undefined,
  };
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
}

/**
 * The row without the later columns, or null when it has none. `lost` says
 * whether anything the reader entered or imported went with them.
 */
export function withoutLaterColumns<T extends object>(row: T): { row: T; lost: boolean } | null {
  const rest = { ...row } as Record<string, unknown>;
  let found = false;
  let lost = false;
  for (const column of LATER_COLUMNS) {
    if (!(column in rest)) continue;
    found = true;
    if (column !== "captured_from" && rest[column] != null) lost = true;
    delete rest[column];
  }
  return found ? { row: rest as T, lost } : null;
}

export const PAPER_DETAILS_UNAVAILABLE =
  "Volume, pages, citation key, reading position and extra links need a database update that has not been applied yet.";
