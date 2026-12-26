import type { CreatePapersOptions, PaperRowResult } from "../../../hooks/usePapers";
import type { CrossrefPaper, Paper, PaperDraft } from "../../../types/database";
import { buildPaperPayload, findLibraryPaperByDoi, normalizeDoi } from "../../../utils/paperUtils";

export const MAX_KEYWORD_BATCH = 50;
export type BatchAdd = (drafts: PaperDraft[], options?: CreatePapersOptions) => Promise<Paper[]>;
export type BatchChoice = { paper: CrossrefPaper; id: string };
export type BatchReceipt = { paper: CrossrefPaper; result: PaperRowResult };

export function keywordPaperKey(paper: CrossrefPaper): string {
  return normalizeDoi(paper.doi ?? "") || JSON.stringify([paper.title, paper.authors, paper.publicationDate]).toLowerCase();
}

export function uniqueKeywordPapers(papers: readonly CrossrefPaper[]): CrossrefPaper[] {
  const seen = new Set<string>();
  return papers.filter(paper => {
    const key = keywordPaperKey(paper);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function knownKeywordPaper(paper: CrossrefPaper, library: readonly Paper[], owner: string) {
  return findLibraryPaperByDoi(library.filter(row => row.user_id === owner), paper.doi);
}

/** Called only after explicit confirmation. Row IDs survive retries; the
 * existing server batch API still performs authoritative DOI deduplication. */
export async function saveKeywordBatch(
  selected: readonly BatchChoice[],
  library: readonly Paper[],
  owner: string,
  add: BatchAdd,
  isCurrent: () => boolean,
): Promise<Map<string, BatchReceipt> | null> {
  if (!isCurrent()) return null;
  const receipt = new Map<string, BatchReceipt>();
  const seen = new Set<string>();
  const sending: BatchChoice[] = [];
  for (const row of selected.slice(0, MAX_KEYWORD_BATCH)) {
    const key = keywordPaperKey(row.paper);
    if (seen.has(key)) continue;
    seen.add(key);
    const existing = knownKeywordPaper(row.paper, library, owner);
    if (existing) {
      receipt.set(key, { paper: row.paper, result: { outcome: "existing", paperId: existing.id } });
      continue;
    }
    // A missing callback/transport failure must not be reported as success.
    receipt.set(key, { paper: row.paper, result: { outcome: "failed" } });
    sending.push(row);
  }
  if (!isCurrent()) return null;
  if (sending.length) {
    try {
      await add(sending.map(row => buildPaperPayload(row.paper)), {
        ids: sending.map(row => row.id),
        onRow: (index, result) => {
          if (!isCurrent()) return;
          const row = sending[index];
          if (row) receipt.set(keywordPaperKey(row.paper), { paper: row.paper, result });
        },
      });
    } catch {
      // Keep explicit per-row successes, and leave unknown outcomes retryable
      // with the same IDs. The shared batch path owns transport error reporting.
    }
  }
  return isCurrent() ? receipt : null;
}
