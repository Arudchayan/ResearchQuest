import { useId } from "react";

import type { CrossrefPaper } from "../../../types/database";
import { Button } from "../../ui/button";
import { cn } from "../../../lib/utils";
import { Field } from "../../ui/Field";
import { Input, Select } from "../../ui/input";
import { Label } from "../../ui/label";
import { ClearableInput } from "./ClearableInput";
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
        <div>
          <Label htmlFor="view-search-input">Title or keywords</Label>
          <div className="mt-1 flex gap-2">
            <ClearableInput id="view-search-input" value={searchQuery} onChange={setSearchQuery} placeholder="CRISPR gene editing" />
            <Button type="submit" disabled={loading || !searchQuery.trim() || !!yearError}>Search</Button>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <Field label="Results">
            <Select value={resultLimit} onChange={(event) => setResultLimit(event.target.value)}>
              {["10", "25", "50"].map((limit) => <option key={limit} value={limit}>{limit}</option>)}
            </Select>
          </Field>
          <Field label="Sort by">
            <Select value={sortField} onChange={(event) => setSortField(event.target.value)}>
              <option value="score">Relevance</option>
              <option value="published">Date</option>
            </Select>
          </Field>
          <Field label="Order">
            <Select value={sortOrder} onChange={(event) => setSortOrder(event.target.value)}>
              <option value="desc">Descending</option>
              <option value="asc">Ascending</option>
            </Select>
          </Field>
          {([
            ["From year", fromYear, setFromYear],
            ["To year", toYear, setToYear],
          ] as const).map(([label, value, onChange]) => (
            <div key={label} className="flex min-w-0 flex-col gap-1">
              <Label htmlFor={`${label}-${idPrefix}`}>{label}</Label>
              <Input
                id={`${label}-${idPrefix}`}
                inputMode="numeric"
                maxLength={4}
                value={value}
                onChange={(event) => onChange(event.target.value)}
                aria-invalid={!!yearError}
                aria-describedby={yearError ? `years-${idPrefix}` : undefined}
              />
            </div>
          ))}
        </div>
        {yearError && (
          <p id={`years-${idPrefix}`} role="alert" className="text-small text-destructive">
            {yearError}
          </p>
        )}
      </form>

      {searchResults.length > 0 && (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="max-h-[26rem] overflow-y-auto border-y border-border-subtle">
            {searchResults.map((result, index) => (
              <button
                key={result.doi || index}
                type="button"
                onClick={() => setSelectedResult(result)}
                aria-pressed={selectedResult === result}
                className={cn(
                  "block w-full border-b border-border-subtle px-3 py-2 text-left -outline-offset-2 hover:bg-bg-elevated",
                  selectedResult === result && "current-fill hover:bg-primary-50",
                )}
              >
                <span className="line-clamp-2 font-serif text-row font-semibold">{result.title}</span>
                <span className="block truncate text-caption text-text-secondary">{displayAuthors(result.authors)}</span>
                {result.notices?.some((notice) => notice.type === "retraction" && notice.about === "this-work") && (
                  <span className="block text-caption font-semibold text-destructive">Retracted</span>
                )}
              </button>
            ))}
            {hasMore ? (
              <Button
                type="button"
                variant="ghost"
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
          {selectedResult ? (
            <article>
              <h3 className="font-serif text-record font-semibold">{selectedResult.title}</h3>
              <p className="mt-1 text-text-secondary">{displayAuthors(selectedResult.authors)}</p>
              <div className="mt-3 empty:hidden">
                <PaperNotices notices={selectedResult.notices} />
              </div>
              {selectedResult.sourceUrl && isValidUrl(selectedResult.sourceUrl) && (
                <a href={selectedResult.sourceUrl} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block text-primary-500 underline-offset-2 hover:underline">
                  View original source
                </a>
              )}
              <p className="mt-3 reading line-clamp-6">{selectedResult.abstract}</p>
              <div className="mt-4 flex justify-end">
                <Button type="button" onClick={() => void onAdd()} disabled={loading || isAdding}>
                  {isAdding ? "Adding…" : "Add to library"}
                </Button>
              </div>
            </article>
          ) : (
            <p className="text-text-secondary">Choose a result to see its details.</p>
          )}
        </div>
      )}
    </div>
  );
}
