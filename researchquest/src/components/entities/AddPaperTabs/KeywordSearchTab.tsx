import { useRef, useId } from "react";
import { Loader, Search, X, BookOpen, Plus, ExternalLink } from "lucide-react";
import type { CrossrefPaper } from "../../../types/database";
import { Tooltip, TooltipTrigger, TooltipContent } from "../../ui/tooltip";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { displayAuthors } from "../../../utils/authorName";
import { PaperNotices } from "../../papers/PaperNotices";

interface KeywordSearchTabProps {
  searchQuery: string;
  setSearchQuery: (val: string) => void;
  onSearch: (query: string) => Promise<void>;
  onAdd: () => Promise<void>;
  loading: boolean;
  isAdding: boolean;
  searchResults: CrossrefPaper[];
  selectedResult: CrossrefPaper | null;
  setSelectedResult: (res: CrossrefPaper) => void;
  hasMore: boolean;
  onLoadMore: () => Promise<void>;
  resultLimit: string;
  setResultLimit: (val: string) => void;
  sortField: string;
  setSortField: (val: any) => void;
  sortOrder: string;
  setSortOrder: (val: any) => void;
  fromYear: string;
  setFromYear: (val: string) => void;
  toYear: string;
  setToYear: (val: string) => void;
  yearError: string | null;
  isValidUrl: (url: string) => boolean;
}

export function KeywordSearchTab({
  searchQuery,
  setSearchQuery,
  onSearch,
  onAdd,
  loading,
  isAdding,
  searchResults,
  selectedResult,
  setSelectedResult,
  hasMore,
  onLoadMore,
  resultLimit,
  setResultLimit,
  sortField,
  setSortField,
  sortOrder,
  setSortOrder,
  fromYear,
  setFromYear,
  toYear,
  setToYear,
  yearError,
  isValidUrl,
}: KeywordSearchTabProps) {
  const searchInputRef = useRef<HTMLInputElement>(null);
  const idPrefix = useId();

  return (
    <div className="space-y-6">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (searchQuery.trim()) {
            void onSearch(searchQuery);
          }
        }}
      >
        <label htmlFor="view-search-input" className="block text-sm font-medium text-text-primary mb-3">
          Search by Keywords or Title
        </label>
        <div className="flex flex-col gap-3 lg:flex-row">
          <div className="relative flex-1">
            <input
              ref={searchInputRef}
              id="view-search-input"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="e.g., CRISPR gene editing"
              className="w-full px-4 py-3 bg-bg-base border border-border-subtle rounded-lg focus:ring-2 focus:ring-primary-500"
            />
            {searchQuery && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => { setSearchQuery(""); searchInputRef.current?.focus(); }}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-text-tertiary"
                    aria-label="Clear search"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </TooltipTrigger>
                <TooltipContent>
                  <p>Clear search</p>
                </TooltipContent>
              </Tooltip>
            )}
          </div>
          <button
            type="submit"
            disabled={loading || !searchQuery.trim() || !!yearError}
            title={!searchQuery.trim() ? "Enter keywords to enable Search." : undefined}
            className="px-6 py-3 bg-primary-500 text-white rounded-lg flex items-center gap-2 hover:bg-primary-600 transition-colors focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-primary-500 focus-visible:outline-offset-2 disabled:opacity-70 disabled:cursor-not-allowed"
          >
            {loading ? <Loader className="w-5 h-5 animate-spin" /> : <Search className="w-5 h-5" />}
            Search
          </button>
        </div>
        {!searchQuery.trim() && (
          <p aria-live="polite" className="mt-2 text-sm text-text-secondary">
            Enter keywords to enable Search.
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-3">
           <div>
             <label htmlFor={`limit-${idPrefix}`} className="block text-sm font-medium mb-1 text-text-secondary">Result Limit</label>
             <select id={`limit-${idPrefix}`} value={resultLimit} onChange={(e) => setResultLimit(e.target.value)} className="w-full bg-bg-base border border-border-subtle rounded-lg px-3 py-2 text-sm focus:outline-hidden focus:ring-2 focus:ring-primary-500">
               <option value="10">10 Results</option>
               <option value="25">25 Results</option>
               <option value="50">50 Results</option>
             </select>
           </div>
           <div>
             <label htmlFor={`field-${idPrefix}`} className="block text-sm font-medium mb-1 text-text-secondary">Sort By</label>
             <select id={`field-${idPrefix}`} value={sortField} onChange={(e) => setSortField(e.target.value)} className="w-full bg-bg-base border border-border-subtle rounded-lg px-3 py-2 text-sm focus:outline-hidden focus:ring-2 focus:ring-primary-500">
               <option value="score">Relevance</option>
               <option value="published">Date</option>
             </select>
           </div>
           <div>
             <label htmlFor={`order-${idPrefix}`} className="block text-sm font-medium mb-1 text-text-secondary">Sort Order</label>
             <select id={`order-${idPrefix}`} value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} className="w-full bg-bg-base border border-border-subtle rounded-lg px-3 py-2 text-sm focus:outline-hidden focus:ring-2 focus:ring-primary-500">
               <option value="desc">Descending</option>
               <option value="asc">Ascending</option>
             </select>
           </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          {([
            ["from", "Published from (year)", fromYear, setFromYear],
            ["to", "Published to (year)", toYear, setToYear],
          ] as const).map(([name, label, value, onChange]) => (
            <label key={name} className="block text-sm font-medium text-text-secondary">
              {label}
              <Input
                inputMode="numeric"
                maxLength={4}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                aria-invalid={!!yearError}
                aria-describedby={yearError ? `years-${idPrefix}` : undefined}
                className="mt-1 bg-bg-base"
              />
            </label>
          ))}
        </div>
        {yearError && (
          <p id={`years-${idPrefix}`} role="alert" className="text-sm text-destructive">
            {yearError}
          </p>
        )}
      </form>

      {searchResults.length > 0 && (
        <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
          <div className="space-y-3 max-h-[520px] overflow-y-auto pr-1">
            {searchResults.map((result, idx) => (
              <button
                key={result.doi || idx}
                onClick={() => setSelectedResult(result)}
                aria-pressed={selectedResult === result}
                className={`w-full text-left p-4 border rounded-xl transition-all hover:bg-bg-elevated/50 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-primary-500 focus-visible:outline-offset-2 ${selectedResult === result ? "border-primary-500 ring-1 ring-primary-500 bg-bg-elevated/50" : "border-border-subtle"}`}
              >
                <h4 className="font-semibold text-text-primary line-clamp-2">{result.title}</h4>
                <p className="text-sm text-text-secondary truncate">{displayAuthors(result.authors)}</p>
                {result.notices?.some((n) => n.type === "retraction" && n.about === "this-work") && (
                  <p className="text-sm font-semibold text-destructive">Retracted</p>
                )}
              </button>
            ))}
            {hasMore ? (
              <Button
                type="button"
                variant="outline"
                className="w-full"
                aria-disabled={loading}
                onClick={() => { if (!loading) void onLoadMore(); }}
              >
                Load more results
              </Button>
            ) : (
              <p className="py-2 text-center text-small text-text-secondary">End of results</p>
            )}
          </div>
          <div className="bg-bg-base border border-border-subtle rounded-xl p-5 shadow-sm">
            {selectedResult ? (
              <div className="space-y-4">
                <h3 className="text-xl font-semibold">{selectedResult.title}</h3>
                <p className="text-sm text-text-secondary">{displayAuthors(selectedResult.authors)}</p>
                <PaperNotices notices={selectedResult.notices} />
                <p className="text-sm text-text-tertiary line-clamp-4">{selectedResult.abstract}</p>
                {selectedResult.sourceUrl && isValidUrl(selectedResult.sourceUrl) && (
                  <a
                    href={selectedResult.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-primary-600 hover:underline"
                  >
                    View original source
                    <ExternalLink className="w-4 h-4" aria-hidden="true" />
                  </a>
                )}
                <button
                  onClick={onAdd}
                  disabled={loading || isAdding}
                  className="w-full py-2.5 bg-primary-500 text-white rounded-lg font-semibold flex justify-center items-center gap-2 hover:bg-primary-600 transition-colors focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-primary-500 focus-visible:outline-offset-2 disabled:opacity-70 disabled:cursor-not-allowed"
                  aria-live="polite"
                  aria-atomic="true"
                >
                  {isAdding ? (
                    <>
                      <Loader className="w-4 h-4 animate-spin" aria-hidden="true" />
                      Adding...
                    </>
                  ) : (
                    <>
                      <Plus className="w-4 h-4" aria-hidden="true" />
                      Add to library
                    </>
                  )}
                </button>
              </div>
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-center text-text-secondary">
                <BookOpen className="w-10 h-10 mb-4 text-text-tertiary" />
                <p>Select a paper to see details.</p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
