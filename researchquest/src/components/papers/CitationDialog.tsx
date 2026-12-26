import * as Tabs from "@radix-ui/react-tabs";
import { useState } from "react";
import { toast } from "sonner";

import type { Paper } from "../../types/database";
import {
  generateAPA,
  generateBibTeX,
  generateChicago,
  generateHarvard,
  generateMLA,
  splitCitationEmphasis,
} from "../../utils/citation";
import { logger } from "../../utils/logger";
import { Button } from "../ui/button";
import { Dialog, DialogActions, DialogContent } from "../ui/Dialog";

const FORMATS = {
  bibtex: { name: "BibTeX", generate: (paper: Paper) => generateBibTeX(paper) },
  apa: { name: "APA", generate: generateAPA },
  mla: { name: "MLA", generate: generateMLA },
  chicago: { name: "Chicago", generate: generateChicago },
  harvard: { name: "Harvard", generate: generateHarvard },
};
type CitationFormat = keyof typeof FORMATS;

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Puts the citation on the clipboard as plain text, plus HTML carrying its
 * italics for rich editors. Where rich writing is unavailable or refused, the
 * plain text still lands.
 */
async function copyCitation(plain: string, before: string, emphasis: string, after: string) {
  if (emphasis && typeof ClipboardItem !== "undefined" && navigator.clipboard.write) {
    const html = `${escapeHtml(before)}<i>${escapeHtml(emphasis)}</i>${escapeHtml(after)}`;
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

/** One paper's reference in five formats, ready to copy. */
export function CitationDialog({ paper, open, onOpenChange }: {
  paper: Paper;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [format, setFormat] = useState<CitationFormat>("bibtex");
  // The text last copied, so the button says "Copied" only for what it shows.
  const [copied, setCopied] = useState("");
  const { name, generate } = FORMATS[format];
  const citation = generate(paper);
  const { before, emphasis, after } =
    format === "bibtex" ? { before: citation, emphasis: "", after: "" } : splitCitationEmphasis(paper, format, citation);

  const copy = async () => {
    try {
      await copyCitation(citation, before, emphasis, after);
      setCopied(citation);
      toast.success(`${name} copied`);
    } catch (error) {
      toast.error("The citation could not be copied");
      logger.error("Clipboard error", error);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { setCopied(""); onOpenChange(next); }}>
      <DialogContent title="Cite paper" size="md">
        <Tabs.Root value={format} onValueChange={(next) => setFormat(next as CitationFormat)}>
          <Tabs.List aria-label="Format" className="flex gap-1 overflow-x-auto border-b border-border-subtle">
            {Object.entries(FORMATS).map(([value, entry]) => (
              <Tabs.Trigger
                key={value}
                value={value}
                className="control-size -mb-px border-b-2 border-transparent px-3 text-small text-text-secondary -outline-offset-2 hover:text-text-primary data-[state=active]:border-primary-500 data-[state=active]:font-semibold data-[state=active]:text-text-primary"
              >
                {entry.name}
              </Tabs.Trigger>
            ))}
          </Tabs.List>
          <Tabs.Content value={format} className="mt-4">
            <pre className={`max-h-96 overflow-auto whitespace-pre-wrap wrap-break-word rounded-control bg-bg-elevated p-4 ${format === "bibtex" ? "font-mono text-small" : "font-serif text-reading"}`}>
              {before}
              {emphasis && <em>{emphasis}</em>}
              {after}
            </pre>
          </Tabs.Content>
        </Tabs.Root>
        <DialogActions>
          <Button type="button" onClick={() => void copy()}>
            {copied === citation ? "Copied" : `Copy ${name}`}
          </Button>
        </DialogActions>
      </DialogContent>
    </Dialog>
  );
}
