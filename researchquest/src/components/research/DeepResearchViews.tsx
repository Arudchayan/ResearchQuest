import { useState, type RefObject } from "react";
import { Button } from "../ui/button";
import { isDemoMode } from "../../lib/supabase";
import {
  type DeepResearchData,
  type DeepResearchPaper,
  type ResearchSort,
  CLAIMS_NOT_CHECKED,
  evidenceBasis,
  formatYears,
  paperMeta,
  sortSources,
  type YearFilter,
} from "../../utils/deepResearch";
import { parseYearRange, type YearErrors } from "../../utils/deepResearchRun";

const LINK_CLASS =
  "underline rounded focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus";
const FIELD_CLASS =
  "rounded-control border border-border-subtle bg-bg-surface px-3 py-2 text-small text-text-primary focus:outline-hidden focus:ring-2 focus:ring-focus disabled:opacity-60";

function Title({ paper }: { paper: DeepResearchPaper }) {
  return paper.url ? (
    <a href={paper.url} target="_blank" rel="noreferrer" className={LINK_CLASS}>
      {paper.title}
    </a>
  ) : (
    <>{paper.title}</>
  );
}

export function QueryForm({
  inputRef,
  query,
  onChange,
  onSearch,
  disabled,
  saving,
}: {
  inputRef: RefObject<HTMLInputElement | null>;
  query: string;
  onChange: (query: string) => void;
  onSearch: (years: Partial<YearFilter>) => void;
  disabled: boolean;
  saving: boolean;
}) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [errors, setErrors] = useState<YearErrors>({});

  const yearField = (key: keyof YearErrors, label: string, value: string, set: (value: string) => void) => (
    <div className="space-y-1">
      <label htmlFor={`deep-research-${key}`} className="block text-caption text-text-secondary">
        {label}
      </label>
      <input
        id={`deep-research-${key}`}
        value={value}
        onChange={(event) => {
          set(event.target.value);
          setErrors({});
        }}
        disabled={disabled}
        inputMode="numeric"
        maxLength={4}
        aria-invalid={Boolean(errors[key])}
        aria-describedby={errors[key] ? `deep-research-${key}-error` : undefined}
        className={`w-32 ${FIELD_CLASS}`}
      />
      {errors[key] && (
        <p id={`deep-research-${key}-error`} role="alert" className="text-caption text-destructive">
          {errors[key]}
        </p>
      )}
    </div>
  );

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const range = parseYearRange(from, to);
        if ("errors" in range) return setErrors(range.errors);
        onSearch(range.years);
      }}
      className="space-y-2"
    >
      <label htmlFor="deep-research-query" className="block text-sm font-medium text-text-secondary">
        Search query
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          ref={inputRef}
          id="deep-research-query"
          value={query}
          onChange={(event) => onChange(event.target.value)}
          disabled={disabled}
          maxLength={2000}
          aria-describedby="deep-research-destination"
          className={`flex-1 ${FIELD_CLASS}`}
        />
        <Button type="submit" size="sm" disabled={disabled || saving || !query.trim()}>
          Search sources
        </Button>
      </div>
      <div className="flex flex-wrap items-start gap-2">
        {yearField("from", "From year (optional)", from, setFrom)}
        {yearField("to", "Through year (optional)", to, setTo)}
      </div>
      <p id="deep-research-destination" className="text-caption text-text-tertiary">
        {isDemoMode
          ? "Demo mode: results are simulated and nothing is sent anywhere."
          : "Searching sends only this query and the years to Semantic Scholar. No AI is used at this step. Closing this panel discards anything not saved."}
      </p>
    </form>
  );
}

const meta = (paper: DeepResearchPaper) =>
  [...paperMeta(paper, 3), ...(paper.abstract ? [] : ["no abstract"])].join(" · ");

export function ScreeningList({
  papers,
  excluded,
  onToggle,
}: {
  papers: DeepResearchPaper[];
  excluded: ReadonlySet<string>;
  onToggle: (id: string) => void;
}) {
  const [sort, setSort] = useState<ResearchSort>("relevance");
  return (
    <>
    <label className="flex items-center gap-2 text-caption text-text-secondary">
      Sort by
      <select
        value={sort}
        onChange={(event) => setSort(event.target.value as ResearchSort)}
        className="rounded-control border border-border-subtle bg-bg-surface px-2 py-1 text-small text-text-primary focus:outline-hidden focus:ring-2 focus:ring-focus"
      >
        <option value="relevance">Relevance</option>
        <option value="year">Publication year, newest first</option>
        <option value="citations">Citations, most first</option>
      </select>
    </label>
    <ul aria-label="Search results" className="space-y-2">
      {sortSources(papers, sort).map((paper) => {
        const id = paper.id ?? paper.title;
        return (
          <li key={id} className="rounded-control border border-border-subtle bg-bg-base p-3">
            <div className="flex items-start gap-3">
              <input
                type="checkbox"
                id={`research-source-${id}`}
                checked={!excluded.has(id)}
                onChange={() => onToggle(id)}
                className="mt-1 h-4 w-4 shrink-0"
              />
              <div className="min-w-0 space-y-1">
                <label htmlFor={`research-source-${id}`} className="block text-small font-medium text-text-primary">
                  {paper.title}
                </label>
                <p className="text-caption text-text-tertiary">{meta(paper)}</p>
                {paper.abstract && (
                  <p className="text-caption text-text-secondary line-clamp-3">{paper.abstract}</p>
                )}
                {paper.url && (
                  <a href={paper.url} target="_blank" rel="noreferrer" className={`text-caption text-text-secondary ${LINK_CLASS}`}>
                    View on Semantic Scholar<span className="sr-only">: {paper.title}</span>
                  </a>
                )}
              </div>
            </div>
          </li>
        );
      })}
    </ul>
    </>
  );
}

/** The filters behind the list, and whether there is more of it. */
export function ResultsScope({
  found,
  hasMore,
  busy,
  onLoadMore,
}: {
  found: DeepResearchData;
  hasMore: boolean;
  busy: boolean;
  onLoadMore: () => void;
}) {
  const asked = formatYears(found.requested);
  const paged = found.nextOffset !== undefined;
  const loaded = found.papers?.length ?? 0;
  return (
    <div className="space-y-2 text-caption text-text-tertiary">
      {formatYears(found.filters) && <p>Showing works {formatYears(found.filters)}.</p>}
      {asked && !found.filters && (
        <p role="alert">
          Year range not applied: the search service needs updating. These results cover all years.
        </p>
      )}
      {hasMore && (
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onLoadMore}>
          Load more
        </Button>
      )}
      {!paged && <p>This version of the search service returns one page only.</p>}
      {paged && !hasMore && loaded > 0 && (
        <p>
          {found.nextOffset === null
            ? "End of results: there are no more for this search."
            : `Showing the first ${loaded}. Refine the query to see others.`}
        </p>
      )}
    </div>
  );
}

export function ReportView({
  draft,
  excluded,
}: {
  draft: DeepResearchData;
  excluded: DeepResearchPaper[];
}) {
  const papers = draft.papers ?? [];
  return (
    <div className="space-y-3 text-small text-text-secondary">
      <p className="font-medium text-text-primary">The AI read {evidenceBasis(papers)}</p>
      {draft.claims?.length ? <p>{CLAIMS_NOT_CHECKED}</p> : null}
      <ul aria-label="Summary claims" className="space-y-2">
        {draft.claims?.map((claim, i) => (
          <li key={i}>
            {claim.text}{" "}
            {claim.sourceIds.length ? (
              claim.sourceIds.map((id) => {
                const url = papers.find((p) => p.id === id)?.url;
                return url ? (
                  <a key={id} href={url} target="_blank" rel="noreferrer" className={`mr-1 ${LINK_CLASS}`}>
                    [{id}]
                  </a>
                ) : (
                  <span key={id} className="mr-1">[{id}]</span>
                );
              })
            ) : (
              <span className="text-text-tertiary">[no source cited]</span>
            )}
          </li>
        ))}
      </ul>
      <p>Suggested keywords: {draft.suggestedKeywords.join(", ")}</p>
      <h3 className="font-semibold text-text-primary">
        {papers.length} source(s) used, {excluded.length} excluded
      </h3>
      <ul aria-label="Sources used" className="space-y-1">
        {papers.map((paper) => (
          <li key={paper.id}>
            [{paper.id}] <Title paper={paper} /> <span className="text-text-tertiary">{meta(paper)}</span>
          </li>
        ))}
      </ul>
      {excluded.length > 0 && (
        <p className="text-text-tertiary">Excluded: {excluded.map((p) => p.title).join("; ")}</p>
      )}
    </div>
  );
}
