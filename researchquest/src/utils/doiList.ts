/** Turn a pasted list of DOIs into import entries, one per identifier. */
import type { CrossrefPaper, Paper, PaperDraft, PaperNotice } from "../types/database";
import { DOI_PATTERN, normalizeDoi, resolveIdentifier } from "./identifier";
import { buildPaperPayload, findLibraryPaperByDoi } from "./paperUtils";
import type { ImportEntry } from "./referenceImport";

/** The lookup service allows 30 requests a minute. */
export const MAX_DOI_LIST = 30;
const CONCURRENCY = 3;

export function splitDoiList(text: string): string[] {
  return text
    .split(/\s+/)
    .map((token) => token.replace(/^[,;]+|[,;]+$/g, ""))
    .filter((token) => token && !/^(?:doi|arxiv):$/i.test(token));
}

/**
 * Each distinct DOI is looked up once, a few at a time, and not at all when the
 * library already has it. After the service asks us to slow down, the rest are
 * left for another try.
 */
export async function lookupDoiList(
  tokens: readonly string[],
  library: readonly Paper[],
  search: (doi: string) => Promise<CrossrefPaper | null>,
  onProgress?: (done: number, total: number) => void,
): Promise<ImportEntry[]> {
  const found = new Map<string, { draft?: PaperDraft; problem?: string; notices?: PaperNotice[] | undefined }>();
  const queue: string[] = [];
  for (const doi of new Set(tokens.map(normalizeDoi))) {
    const saved = DOI_PATTERN.test(doi) ? findLibraryPaperByDoi(library, doi) : undefined;
    if (saved) {
      const { title, authors } = saved;
      found.set(doi, { draft: { title, authors, doi } });
    } else if (DOI_PATTERN.test(doi)) {
      queue.push(doi);
    } else {
      found.set(doi, { problem: "Not a DOI" });
    }
  }

  const total = queue.length;
  let done = 0;
  let limited = false;
  const work = async () => {
    for (let doi = queue.shift(); doi; doi = queue.shift()) {
      try {
        const paper = limited ? undefined : await search(doi);
        if (paper === undefined) throw new Error("Too many requests");
        found.set(
          doi,
          paper
            ? { draft: buildPaperPayload(paper), notices: paper.notices }
            : { problem: "No record found for this DOI" },
        );
      } catch (error) {
        limited ||= /too many requests/i.test(String(error));
        found.set(doi, {
          problem: limited
            ? "Not looked up: too many requests. Try again in a minute"
            : "Lookup failed. Try again",
        });
      }
      onProgress?.(++done, total);
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, work));

  return tokens.map((token, index) => {
    const { draft, problem, notices } = found.get(normalizeDoi(token))!;
    // As in the single lookup, a pasted arXiv link stays the source link.
    const arxivUrl = resolveIdentifier(token)?.arxivUrl;
    return {
      id: `doi-${index + 1}`,
      originalId: token,
      draft: draft ? { ...draft, ...(arxivUrl && { source_url: arxivUrl }) } : { title: token, authors: [] },
      ...(problem && { problem }),
      ...(notices && { notices }),
    };
  });
}
