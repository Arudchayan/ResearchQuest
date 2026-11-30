import { useRef } from "react";
import {
  ArrowUpDown,
  Download,
  FileJson,
  FileText,
  Plus,
  Search,
  Table,
  X,
} from "lucide-react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Button } from "../ui/button";
import type { IdeaExportFormat, IdeaSortOption } from "./ideaBoardData";

interface HeaderActionsProps {
  onExport: (format: IdeaExportFormat) => void;
  onCreate: () => void;
}

export function IdeaBoardHeaderActions({
  onExport,
  onCreate,
}: HeaderActionsProps) {
  return (
    <>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <Button type="button" variant="outline">
            <Download aria-hidden="true" />
            Export
          </Button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            className="z-dropdown min-w-44 rounded-surface border border-border-subtle bg-bg-surface p-1 shadow-md animate-in fade-in-0 zoom-in-95"
            align="end"
            sideOffset={5}
          >
            <DropdownMenu.Item
              onSelect={() => onExport("markdown")}
              className="flex cursor-pointer items-center gap-2 rounded-control px-3 py-2 text-small text-text-secondary outline-none transition-colors hover:bg-bg-elevated hover:text-text-primary focus:bg-bg-elevated focus-visible:ring-2 focus-visible:ring-focus"
            >
              <FileText aria-hidden="true" className="h-4 w-4" />
              Markdown (.md)
            </DropdownMenu.Item>
            <DropdownMenu.Item
              onSelect={() => onExport("csv")}
              className="flex cursor-pointer items-center gap-2 rounded-control px-3 py-2 text-small text-text-secondary outline-none transition-colors hover:bg-bg-elevated hover:text-text-primary focus:bg-bg-elevated focus-visible:ring-2 focus-visible:ring-focus"
            >
              <Table aria-hidden="true" className="h-4 w-4" />
              CSV (.csv)
            </DropdownMenu.Item>
            <DropdownMenu.Item
              onSelect={() => onExport("json")}
              className="flex cursor-pointer items-center gap-2 rounded-control px-3 py-2 text-small text-text-secondary outline-none transition-colors hover:bg-bg-elevated hover:text-text-primary focus:bg-bg-elevated focus-visible:ring-2 focus-visible:ring-focus"
            >
              <FileJson aria-hidden="true" className="h-4 w-4" />
              JSON (.json)
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <Button type="button" onClick={onCreate} aria-label="Create a new idea">
        <Plus aria-hidden="true" />
        New Idea
      </Button>
    </>
  );
}

interface FilterProps {
  searchQuery: string;
  setSearchQuery: (value: string) => void;
  sortOption: IdeaSortOption;
  setSortOption: (value: IdeaSortOption) => void;
}

export function IdeaBoardFilters({
  searchQuery,
  setSearchQuery,
  sortOption,
  setSortOption,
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
          className="w-full rounded-control border border-border-subtle bg-bg-base py-2 pl-10 pr-12 text-small text-text-primary placeholder:text-text-tertiary focus:outline-none focus:ring-2 focus:ring-focus"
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
        <ArrowUpDown
          className="h-4 w-4 flex-shrink-0 text-text-tertiary"
          aria-hidden="true"
        />
        <select
          value={sortOption}
          onChange={(e) => setSortOption(e.target.value as IdeaSortOption)}
          className="min-w-44 cursor-pointer rounded-control border border-border-subtle bg-bg-base px-3 py-2 text-small text-text-primary focus:outline-none focus:ring-2 focus:ring-focus"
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
