import { useState } from "react";
import {
  type DeepResearchData,
  type DeepResearchPaper,
  type ResearchSort,
  evidenceBasis,
  sortSources,
} from "../../utils/deepResearch";

const LINK_CLASS =
  "underline rounded focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus";

function Title({ paper }: { paper: DeepResearchPaper }) {
  return paper.url ? (
    <a href={paper.url} target="_blank" rel="noreferrer" className={LINK_CLASS}>
      {paper.title}
    </a>
  ) : (
    <>{paper.title}</>
  );
}

function meta(paper: DeepResearchPaper): string {
  return [
    paper.authors.slice(0, 3).join(", "),
    paper.year,
    paper.citationCount != null ? `${paper.citationCount} citations` : null,
  ]
    .filter((part) => part !== null && part !== "")
    .join(" · ");
}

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
        className="rounded-control border border-border-subtle bg-bg-base px-2 py-1 text-small text-text-primary focus:outline-hidden focus:ring-2 focus:ring-focus"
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
                className="mt-1 h-4 w-4 shrink-0 accent-primary-500"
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
      <ul aria-label="Summary claims" className="space-y-2">
        {draft.claims?.map((claim, i) => (
          <li key={i}>
            {claim.text}{" "}
            {claim.supported ? (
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
              <span className="text-text-tertiary">[unsupported: no matching source]</span>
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
