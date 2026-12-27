import { useMemo, useState } from "react";
import { toast } from "sonner";

import type { Paper } from "../../types/database";
import { generateBibTeX } from "../../utils/bibtexWriter";
import { CITATION_STYLES, citationRuns, type CitationRun, type CitationStyle } from "../../utils/citation";
import { logger } from "../../utils/logger";
import { Button } from "../ui/button";
import { Dialog, DialogActions, DialogContent } from "../ui/Dialog";
import { TabList, TabPanel } from "../ui/Tabs";

type CitationFormat = "bibtex" | CitationStyle;
const FORMATS: Record<CitationFormat, string> = { bibtex: "BibTeX", ...CITATION_STYLES };

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Puts the citation on the clipboard as plain text, plus HTML carrying its
 * italics for rich editors. Where rich writing is unavailable or refused, the
 * plain text still lands.
 */
async function copyCitation(plain: string, runs: CitationRun[]) {
  if (runs.some((run) => run.italic) && typeof ClipboardItem !== "undefined" && navigator.clipboard.write) {
    const html = runs.map(({ text, italic }) => (italic ? `<i>${escapeHtml(text)}</i>` : escapeHtml(text))).join("");
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/html": new Blob([html], { type: "text/html" }),
          "text/plain": new Blob([plain], { type: "text/plain" }),
        }),
      ]);
      return;
    } catch (err) {
      logger.warn("Rich clipboard write failed; copying plain text", err);
    }
  }
  await navigator.clipboard.writeText(plain);
}

/** Mounted while the dialog is on screen, so a reference is only worked out when asked for. */
function Citation({ paper, format, onFormatChange }: {
  paper: Paper;
  format: CitationFormat;
  onFormatChange: (format: CitationFormat) => void;
}) {
  // The text last copied, so the button says "Copied" only for what it shows.
  const [copied, setCopied] = useState("");
  const name = FORMATS[format];
  const runs = useMemo<CitationRun[]>(
    () => (format === "bibtex" ? [{ text: generateBibTeX(paper), italic: false }] : citationRuns(paper, format)),
    [paper, format],
  );
  const citation = runs.map((run) => run.text).join("");

  const copy = async () => {
    try {
      await copyCitation(citation, runs);
      setCopied(citation);
      toast.success(`${name} copied`);
    } catch (error) {
      toast.error("The citation could not be copied");
      logger.error("Clipboard error", error);
    }
  };

  return (
    <>
      <TabList
        group="cite"
        label="Format"
        value={format}
        onChange={onFormatChange}
        tabs={Object.entries(FORMATS).map(([value, label]) => ({ value: value as CitationFormat, label }))}
      />
      <TabPanel group="cite" value={format} className="mt-4">
        <pre className={`max-h-96 overflow-auto whitespace-pre-wrap wrap-break-word rounded-control bg-bg-elevated p-4 ${format === "bibtex" ? "font-mono text-small" : "font-serif text-reading"}`}>
          {runs.map(({ text, italic }, index) => (italic ? <em key={index}>{text}</em> : text))}
        </pre>
      </TabPanel>
      <DialogActions>
        <Button type="button" onClick={() => void copy()}>
          {copied === citation ? "Copied" : `Copy ${name}`}
        </Button>
      </DialogActions>
    </>
  );
}

/** One paper's reference in five formats, ready to copy. */
export function CitationDialog({ paper, open, onOpenChange }: {
  paper: Paper;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [format, setFormat] = useState<CitationFormat>("bibtex");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Cite paper" size="md">
        <Citation paper={paper} format={format} onFormatChange={setFormat} />
      </DialogContent>
    </Dialog>
  );
}
