import { toast } from "sonner";

import { useAppStore } from "../store/appStore";
import type { Idea } from "../types/database";
import { citationKeyParts } from "./citationKey";
import { convertIdeasToCSV, convertIdeasToJSON, convertIdeasToMarkdown, downloadFile, type SourceName } from "./export";
import { logger } from "./logger";
import { displayNoteTitle } from "./text";

export type IdeaExportFormat = "markdown" | "csv" | "json";

export const IDEA_EXPORT_FORMATS: readonly {
  format: IdeaExportFormat;
  name: string;
  extension: string;
  type: string;
  convert: (ideas: Idea[], nameOf: SourceName) => string;
}[] = [
  { format: "markdown", name: "Markdown", extension: "md", type: "text/markdown", convert: convertIdeasToMarkdown },
  { format: "csv", name: "CSV", extension: "csv", type: "text/csv", convert: convertIdeasToCSV },
  { format: "json", name: "JSON", extension: "json", type: "application/json", convert: convertIdeasToJSON },
];

/** Names the papers and notes that are loaded, so that the file can be read without the app. */
function sourceNames(): SourceName {
  const { papers, notes } = useAppStore.getState();
  const names = new Map(notes.map((note) => [note.id, `Note “${displayNoteTitle(note)}”`]));
  for (const paper of papers) {
    const { author, year } = citationKeyParts(paper);
    const cite = [author, year].filter(Boolean).join(" ");
    names.set(paper.id, `${paper.title}${cite && ` (${cite})`}`);
  }
  return ({ kind, id }) => names.get(id) ?? `A ${kind} that is not loaded or was deleted (${id})`;
}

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
    downloadFile(target.convert(ideas, sourceNames()), `${filename}-${new Date().toISOString().slice(0, 10)}.${target.extension}`, target.type);
    toast.success(`Exported ${ideas.length === 1 ? "1 idea" : `${ideas.length} ideas`} as ${target.name}`);
  } catch (error) {
    logger.error("Idea export failed", error);
    toast.error("The ideas could not be exported");
  }
}
