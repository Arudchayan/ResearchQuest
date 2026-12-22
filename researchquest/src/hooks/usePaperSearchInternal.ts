import { useState, useCallback, useEffect, useRef } from "react";
import type { CrossrefPaper } from "../types/database";
import type { PaperSearchOptions, PaperSearchPage } from "./usePapers";
import { normalizeDoi } from "../utils/paperUtils";
import { logger } from "../utils/logger";

/** Pass a thrown search error through verbatim when it carries a message. */
function toSearchErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return "Search failed. Please try again.";
}

/** One work, however many pages Crossref repeats it on. */
function paperIdentity(paper: CrossrefPaper): string {
  return normalizeDoi(paper.doi ?? "") ||
    JSON.stringify([paper.title, paper.authors, paper.publicationDate]).toLowerCase();
}

interface UsePaperSearchProps {
  searchByDOI: (doi: string, signal?: AbortSignal) => Promise<CrossrefPaper | null>;
  searchByQuery: (
    query: string,
    options?: PaperSearchOptions,
    signal?: AbortSignal,
  ) => Promise<PaperSearchPage>;
}

export function usePaperSearch({ searchByDOI, searchByQuery }: UsePaperSearchProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [searchResults, setSearchResults] = useState<CrossrefPaper[]>([]);
  const [doiResult, setDoiResult] = useState<CrossrefPaper | null>(null);
  const [selectedResult, setSelectedResult] = useState<CrossrefPaper | null>(null);
  // The search "Load more" continues, with the filters it started with.
  const [more, setMore] = useState<{ query: string; options: PaperSearchOptions } | null>(null);
  // Mirror of the hook error for async completion checks: the "not found"
  // fallback below only applies when no hook error is already set.
  const errorRef = useRef(error);
  errorRef.current = error;

  // Only the newest request may touch state: a cancelled or superseded one is
  // aborted, and whatever it still returns is dropped.
  const activeRef = useRef<AbortController | null>(null);

  const cancel = useCallback(() => {
    activeRef.current?.abort();
    activeRef.current = null;
    setLoading(false);
  }, []);

  useEffect(() => cancel, [cancel]);

  const run = useCallback(
    async <T,>(
      label: string,
      request: (signal: AbortSignal) => Promise<T>,
      onResult: (result: T) => void,
    ) => {
      activeRef.current?.abort();
      const controller = new AbortController();
      activeRef.current = controller;
      setLoading(true);
      setError("");
      errorRef.current = "";
      try {
        const result = await request(controller.signal);
        if (activeRef.current === controller) onResult(result);
      } catch (err) {
        if (activeRef.current !== controller) return;
        logger.error(`${label} failed`, err);
        setError(toSearchErrorMessage(err));
      } finally {
        if (activeRef.current === controller) {
          activeRef.current = null;
          setLoading(false);
        }
      }
    },
    [],
  );

  const performDOISearch = useCallback(async (doi: string) => {
    if (!doi.trim()) return;
    setDoiResult(null);
    await run("DOI search", (signal) => searchByDOI(doi.trim(), signal), (result) => {
      if (result) {
        setDoiResult(result);
      } else if (!errorRef.current) {
        setError("Paper not found. Try manual entry or search by keywords.");
      }
    });
  }, [run, searchByDOI]);

  const performQuerySearch = useCallback(async (query: string, options: PaperSearchOptions) => {
    if (!query.trim()) return;
    setSearchResults([]);
    setSelectedResult(null);
    setMore(null);
    const trimmed = query.trim();
    await run("Query search", (signal) => searchByQuery(trimmed, options, signal), ({ papers, nextOffset }) => {
      setSearchResults(papers);
      setSelectedResult(papers[0] ?? null);
      setMore(nextOffset === null ? null : { query: trimmed, options: { ...options, offset: nextOffset } });
      if (papers.length === 0) {
        setError("No papers found. Try different keywords or use manual entry.");
      }
    });
  }, [run, searchByQuery]);

  const loadMore = useCallback(async () => {
    if (!more) return;
    const { query, options } = more;
    await run("Query search", (signal) => searchByQuery(query, options, signal), ({ papers, nextOffset }) => {
      setSearchResults((shown) => {
        const seen = new Set(shown.map(paperIdentity));
        const added = papers.filter((paper) => {
          const identity = paperIdentity(paper);
          return !seen.has(identity) && Boolean(seen.add(identity));
        });
        return [...shown, ...added];
      });
      setMore(nextOffset === null ? null : { query, options: { ...options, offset: nextOffset } });
    });
  }, [more, run, searchByQuery]);

  return {
    loading,
    error,
    setError,
    searchResults,
    setSearchResults,
    doiResult,
    setDoiResult,
    selectedResult,
    setSelectedResult,
    performDOISearch,
    performQuerySearch,
    hasMore: more !== null,
    loadMore,
    cancel,
  };
}
