import { toast } from "sonner";

import type { Idea } from "../types/database";
import { convertIdeasToCSV, convertIdeasToJSON, convertIdeasToMarkdown, downloadFile } from "./export";
import { logger } from "./logger";

export type IdeaExportFormat = "markdown" | "csv" | "json";

export const IDEA_EXPORT_FORMATS: readonly {
  format: IdeaExportFormat;
  name: string;
  extension: string;
  type: string;
  convert: (ideas: Idea[]) => string;
}[] = [
  { format: "markdown", name: "Markdown", extension: "md", type: "text/markdown", convert: convertIdeasToMarkdown },
  { format: "csv", name: "CSV", extension: "csv", type: "text/csv", convert: convertIdeasToCSV },
  { format: "json", name: "JSON", extension: "json", type: "application/json", convert: convertIdeasToJSON },
];

/** Downloads ideas as one file and says how it went. */
export function exportIdeas(ideas: Idea[], format: IdeaExportFormat): void {
  const target = IDEA_EXPORT_FORMATS.find((candidate) => candidate.format === format);
  if (ideas.length === 0 || !target) {
    toast.error("There are no ideas to export");
    return;
  }
  const [only] = ideas;
  const filename = ideas.length === 1 && only ? `idea-${only.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 60)}` : "research-ideas";
  try {
    downloadFile(target.convert(ideas), `${filename}-${new Date().toISOString().slice(0, 10)}.${target.extension}`, target.type);
    toast.success(`Exported ${ideas.length === 1 ? "1 idea" : `${ideas.length} ideas`} as ${target.name}`);
  } catch (error) {
    logger.error("Idea export failed", error);
    toast.error("The ideas could not be exported");
  }
}
