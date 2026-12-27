import { useRef } from "react";
import type { MouseEvent } from "react";
import {
  ArrowUpDown,
  Plus,
  Search,
  X,
} from "lucide-react";
import { CollectionExportMenu } from "../ui/CollectionExportMenu";
import { Button } from "../ui/button";
import type { IdeaExportFormat } from "../../utils/ideaExport";
import type { IdeaSortOption } from "./ideaBoardData";
import type { IdeaBoardView } from "./IdeaBoardViews";
import { cn } from "../../lib/utils";

interface HeaderActionsProps {
  exportScopes: string[];
  onExport: (format: IdeaExportFormat, scope: number) => void;
  onCreate: (event: MouseEvent<HTMLButtonElement>) => void;
}

export function IdeaBoardHeaderActions({
  exportScopes,
  onExport,
  onCreate,
}: HeaderActionsProps) {
  return (
    <>
      <CollectionExportMenu scopes={exportScopes} onExport={onExport} />
      <Button type="button" onClick={onCreate} aria-label="Create a new idea">
        <Plus aria-hidden="true" />
        New Idea
      </Button>
    </>
  );
}

interface ViewTabsProps {
  view: IdeaBoardView;
  setView: (view: IdeaBoardView) => void;
  counts: { review: number; archived: number };
}

export function IdeaBoardViewTabs({ view, setView, counts }: ViewTabsProps) {
  const tabs: { id: IdeaBoardView; label: string; count?: number }[] = [
    { id: "board", label: "Board" },
    { id: "priority", label: "Priority" },
    { id: "review", label: "Review", count: counts.review },
    { id: "archived", label: "Archived", count: counts.archived },
  ];
  return (
    <div
      role="group"
      aria-label="Idea views"
      className="flex flex-wrap gap-x-2 border-b border-border-subtle bg-bg-surface px-4 pt-3 sm:px-4"
    >
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          aria-pressed={view === tab.id}
          onClick={() => setView(tab.id)}
          className={cn(
            "-mb-px rounded-t-control border-b-2 px-3 py-2 text-small font-medium focus:outline-hidden focus-visible:ring-2 focus-visible:ring-focus",
            view === tab.id
              ? "border-primary-500 text-text-primary"
              : "border-transparent text-text-secondary hover:text-text-primary",
          )}
        >
          {tab.label}
          {tab.count !== undefined && tab.count > 0 ? ` (${tab.count})` : ""}
        </button>
      ))}
    </div>
  );
}

interface FilterProps {
  searchQuery: string;
  setSearchQuery: (value: string) => void;
  sortOption: IdeaSortOption;
  setSortOption: (value: IdeaSortOption) => void;
  topics: { id: string; name: string }[];
  topicId: string;
  setTopicId: (value: string) => void;
  /** Present on the board view only. */
  layout?: "columns" | "list";
  setLayout?: (value: "columns" | "list") => void;
}

export function IdeaBoardFilters({
  searchQuery,
  setSearchQuery,
  sortOption,
  setSortOption,
  topics,
  topicId,
  setTopicId,
  layout,
  setLayout,
}: FilterProps) {
  const searchInputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-col gap-4 border-b border-border-subtle bg-bg-surface p-4 sm:flex-row">
      <div className="relative flex-1 sm:max-w-md">
        <label htmlFor="ideas-search-input" className="sr-only">
          Search ideas
        </label>
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-tertiary"
        />
        <input
          id="ideas-search-input"
          ref={searchInputRef}
          type="text"
          placeholder="Search ideas..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="w-full rounded-control border border-border-subtle bg-bg-base py-2 pl-10 pr-12 text-small text-text-primary placeholder:text-text-tertiary focus:outline-hidden focus:ring-2 focus:ring-focus"
          aria-label="Search ideas"
        />
        {searchQuery && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => {
              setSearchQuery("");
              searchInputRef.current?.focus();
            }}
            className="absolute right-1 top-1/2 -translate-y-1/2 text-text-tertiary hover:text-text-primary"
            aria-label="Clear search"
          >
            <X aria-hidden="true" />
          </Button>
        )}
      </div>

      <div className="flex items-center gap-2">
        <label htmlFor="ideas-topic-filter" className="sr-only">
          Filter by topic
        </label>
        <select
          id="ideas-topic-filter"
          value={topicId}
          onChange={(e) => setTopicId(e.target.value)}
          className="min-w-0 max-w-44 cursor-pointer rounded-control border border-border-subtle bg-bg-base px-3 py-2 text-small text-text-primary focus:outline-hidden focus:ring-2 focus:ring-focus"
        >
          <option value="">All topics</option>
          {topics.map((topic) => (
            <option key={topic.id} value={topic.id}>
              {topic.name}
            </option>
          ))}
        </select>
      </div>

      {layout && setLayout && (
        <div role="group" aria-label="Board layout" className="flex items-center gap-1">
          {(["columns", "list"] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={layout === option}
              onClick={() => setLayout(option)}
              className={cn(
                "min-h-11 rounded-control border px-3 py-1 text-small font-medium focus:outline-hidden focus-visible:ring-2 focus-visible:ring-focus md:min-h-0",
                layout === option
                  ? "border-primary-500 text-text-primary"
                  : "border-border-subtle text-text-secondary",
              )}
            >
              {option === "columns" ? "Columns" : "Compact list"}
            </button>
          ))}
        </div>
      )}

      <div className="flex items-center gap-2">
        <ArrowUpDown
          className="h-4 w-4 shrink-0 text-text-tertiary"
          aria-hidden="true"
        />
        <select
          value={sortOption}
          onChange={(e) => setSortOption(e.target.value as IdeaSortOption)}
          className="min-w-44 cursor-pointer rounded-control border border-border-subtle bg-bg-base px-3 py-2 text-small text-text-primary focus:outline-hidden focus:ring-2 focus:ring-focus"
          aria-label="Sort ideas"
        >
          <option value="updated_desc">Last Updated (Newest)</option>
          <option value="updated_asc">Last Updated (Oldest)</option>
          <option value="created_desc">Date Created (Newest)</option>
          <option value="created_asc">Date Created (Oldest)</option>
          <option value="title_asc">Title (A-Z)</option>
          <option value="title_desc">Title (Z-A)</option>
        </select>
      </div>
    </div>
  );
}
