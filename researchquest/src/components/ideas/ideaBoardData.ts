import { compareNewestLibraryRows } from "../../lib/libraryContinuation";
import { toast } from "sonner";
import type { Idea, IdeaStage } from "../../types/database";
import {
  convertIdeasToCSV,
  convertIdeasToJSON,
  convertIdeasToMarkdown,
  downloadFile,
} from "../../utils/export";
import { logger } from "../../utils/logger";

export type IdeaSortOption =
  | "updated_desc"
  | "updated_asc"
  | "created_desc"
  | "created_asc"
  | "title_asc"
  | "title_desc";
export type IdeaExportFormat = "markdown" | "csv" | "json";

export function buildSearchIndex(ideas: Idea[]) {
  return (ideas || []).map((idea) => ({
    idea,
    searchText: [idea.title || "", idea.description || ""]
      .join(" ")
      .toLowerCase(),
  }));
}

function compareText(a: string, b: string) {
  return a > b ? 1 : a < b ? -1 : 0;
}

function compareIdeas(a: Idea, b: Idea, sort: IdeaSortOption) {
  switch (sort) {
    case "updated_desc":
      return compareNewestLibraryRows(a, b);
    case "updated_asc":
      return compareText(a.updated_at, b.updated_at);
    case "created_desc":
      return compareText(b.created_at, a.created_at);
    case "created_asc":
      return compareText(a.created_at, b.created_at);
    case "title_asc":
      return compareText(a.title || "", b.title || "");
    case "title_desc":
      return compareText(b.title || "", a.title || "");
    default:
      return 0;
  }
}

export function filterAndSortIdeas(
  ideas: Idea[],
  index: ReturnType<typeof buildSearchIndex>,
  query: string,
  sort: IdeaSortOption,
) {
  // The unfiltered default intentionally keeps the store's order and array identity.
  if (!query && sort === "updated_desc") return ideas || [];

  const normalizedQuery = query.toLowerCase();
  const result: Idea[] = query ? [] : [...(ideas || [])];
  if (query) {
    for (const { idea, searchText } of index) {
      if (searchText.includes(normalizedQuery)) result.push(idea);
    }
  }
  return result.sort((a, b) => compareIdeas(a, b, sort));
}

export function groupIdeasByStage(ideas: Idea[]) {
  const buckets: Record<IdeaStage, Idea[]> = {
    Seed: [],
    Developing: [],
    Supported: [],
    Mature: [],
  };
  for (const idea of ideas) buckets[idea.stage].push(idea);
  return buckets;
}

export const IDEA_EXPORT_FORMATS: Record<
  IdeaExportFormat,
  { extension: string; mime: string; convert: (ideas: Idea[]) => string }
> = {
  markdown: {
    extension: "md",
    mime: "text/markdown",
    convert: convertIdeasToMarkdown,
  },
  csv: { extension: "csv", mime: "text/csv", convert: convertIdeasToCSV },
  json: {
    extension: "json",
    mime: "application/json",
    convert: convertIdeasToJSON,
  },
};

/** Serialise ideas and download them with the MIME type and extension of `format`. */
export function downloadIdeasExport(
  ideas: Idea[],
  format: IdeaExportFormat,
  baseName: string,
) {
  const { extension, mime, convert } = IDEA_EXPORT_FORMATS[format];
  const timestamp = new Date().toISOString().split("T")[0];
  downloadFile(convert(ideas), `${baseName}-${timestamp}.${extension}`, mime);
}

export function exportBoardIdeas(
  filteredIdeas: Idea[],
  format: IdeaExportFormat,
) {
  if (filteredIdeas.length === 0) {
    toast.error("No ideas to export");
    return;
  }

  try {
    downloadIdeasExport(filteredIdeas, format, "research-ideas");
    toast.success(
      `Exported ${filteredIdeas.length} ideas as ${format.toUpperCase()}`,
    );
  } catch (err) {
    logger.error("Export failed", err);
    toast.error("Failed to export ideas");
  }
}
