import { toast } from "sonner";

import type { Paper } from "../types/database";
import { convertPapersToBibTeX } from "./bibtexWriter";
import { CITATION_STYLES, type CitationStyle } from "./citation";
import { convertPapersToCSV, convertPapersToJSON, convertPapersToMarkdown, downloadFile } from "./export";
import { convertPapersToReferences, convertPapersToRIS } from "./paperBibliography";
import { logger } from "./logger";

export type PaperExportFormat = "markdown" | "bibtex" | "ris" | "references" | "csv" | "json";

const FORMATS: Record<PaperExportFormat, {
  name: string;
  extension: string;
  type: string;
  convert: (papers: Paper[], style: CitationStyle) => string;
}> = {
  markdown: { name: "Markdown", extension: "md", type: "text/markdown", convert: convertPapersToMarkdown },
  bibtex: { name: "BibTeX", extension: "bib", type: "text/plain", convert: convertPapersToBibTeX },
  ris: { name: "RIS", extension: "ris", type: "application/x-research-info-systems", convert: convertPapersToRIS },
  references: { name: "references", extension: "md", type: "text/markdown", convert: convertPapersToReferences },
  csv: { name: "CSV", extension: "csv", type: "text/csv", convert: convertPapersToCSV },
  json: { name: "JSON", extension: "json", type: "application/json", convert: convertPapersToJSON },
};

/** Downloads papers as one file and says how it went. */
export function exportPapers(papers: Paper[], format: PaperExportFormat, filename: string, style: CitationStyle = "apa"): void {
  if (papers.length === 0) {
    toast.error("There are no papers to export");
    return;
  }
  const { name, extension, type, convert } = FORMATS[format];
  try {
    downloadFile(convert(papers, style), `${filename}-${new Date().toISOString().slice(0, 10)}.${extension}`, type);
    toast.success(`Exported ${papers.length === 1 ? "1 paper" : `${papers.length} papers`} as ${format === "references" ? `${CITATION_STYLES[style]} ` : ""}${name}`);
  } catch (error) {
    logger.error("Paper export failed", error);
    toast.error("The papers could not be exported");
  }
}
