import { toast } from "sonner";

import type { Note } from "../../types/database";
import { convertNotesToCSV, convertNotesToJSON, convertNotesToMarkdown, downloadFile } from "../../utils/export";
import { logger } from "../../utils/logger";

export const NOTE_EXPORTS = [["markdown", "Markdown"], ["csv", "CSV"], ["json", "JSON"]] as const;

const FORMATS = {
  markdown: [convertNotesToMarkdown, "md", "text/markdown"],
  csv: [convertNotesToCSV, "csv", "text/csv"],
  json: [convertNotesToJSON, "json", "application/json"],
} as const;

export function exportNotes(notes: Note[], format: keyof typeof FORMATS): void {
  if (notes.length === 0) {
    toast.error("There are no notes to export");
    return;
  }
  try {
    const [convert, extension, type] = FORMATS[format];
    downloadFile(convert(notes), `research-notes-${new Date().toISOString().split("T")[0]}.${extension}`, type);
    toast.success(`Exported ${notes.length === 1 ? "1 note" : `${notes.length} notes`} as ${format.toUpperCase()}`);
  } catch (error) {
    logger.error("Export failed", error);
    toast.error("The notes could not be exported");
  }
}
