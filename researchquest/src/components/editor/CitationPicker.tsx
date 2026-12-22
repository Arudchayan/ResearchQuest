import { useState } from "react";
import { EvidenceClipForm } from "./EvidenceClipForm";
import { Command } from "cmdk";
import { useShallow } from "zustand/react/shallow";
import { BookOpen, Search } from "lucide-react";
import { usePapers } from "../../hooks/usePapers";
import { useAppStore } from "../../store/appStore";
import { extractYear } from "../../utils/citation";
import type { Paper } from "../../types/database";

interface CitationPickerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (citation: string, paper: Paper, append?: boolean, replaceSelection?: boolean) => void | boolean;
  /** The editor has selected text, which is kept unless the user asks to replace it. */
  hasSelection?: boolean;
}

export function CitationPicker({
  open,
  onOpenChange,
  onSelect,
  hasSelection,
}: CitationPickerProps) {
  const userId = useAppStore(useShallow((state) => state.user?.id));
  const { papers, loading } = usePapers(userId);

  const [capture, setCapture] = useState(false);
  const [clipPaper, setClipPaper] = useState<Paper | null>(null);
  const [replace, setReplace] = useState(false);
  const handleSelect = (paper: Paper) => {
    if (capture) {
      setClipPaper(paper);
      return;
    }
    const year = extractYear(paper.publication_date);

    let firstAuthor = "Anonymous";
    if (paper.authors && paper.authors.length > 0) {
      // Parse "Last, First" or "First Last"
      // Simple heuristic: split by comma if exists, else space
      const author = paper.authors[0];
      if (author) {
        if (author.includes(",")) {
          const commaParts = author.split(",");
          firstAuthor = commaParts[0] ? commaParts[0].trim() : "Anonymous";
        } else {
          const parts = author.split(" ");
          const lastName = parts[parts.length - 1];
          firstAuthor = lastName ?? "Anonymous";
        }
      }
    }

    const authorText =
      paper.authors?.length > 1 ? `${firstAuthor} et al.` : firstAuthor;
    const citationText = `(${authorText}, ${year})`;
    const link = paper.doi
      ? `https://doi.org/${paper.doi}`
      : paper.source_url || "";

    // Markdown link format: [(Smith et al., 2023)](https://doi.org/...)
    // If no link, just text: (Smith et al., 2023)
    const markdownCitation = link ? `[${citationText}](${link})` : citationText;

    onSelect(markdownCitation, paper, false, replace);
    onOpenChange(false);
  };

  return (
    <Command.Dialog
      open={open}
      onOpenChange={onOpenChange}
      label="Insert Citation"
    >
      {clipPaper && (
        <EvidenceClipForm
          paper={clipPaper}
          onCancel={() => setClipPaper(null)}
          onInsert={(clip) => {
            if (onSelect(clip, clipPaper, true) === false) return false;
            onOpenChange(false);
            return true;
          }}
        />
      )}
      {!clipPaper && <div className="px-3 pt-3">
        <div className="flex flex-wrap gap-2">
          <OptionToggle pressed={capture} onToggle={() => setCapture(!capture)}>Capture evidence clip</OptionToggle>
          {hasSelection && !capture && (
            <OptionToggle pressed={replace} onToggle={() => setReplace(!replace)}>Replace selected text</OptionToggle>
          )}
        </div>
        {capture && <p className="py-1 text-caption">Choose a paper to clip.</p>}
        {hasSelection && !capture && (
          <p className="py-1 text-caption">
            {replace ? "The citation will replace your selection." : "The citation goes after your selection."}
          </p>
        )}
      </div>}
      {!clipPaper && <div
        className="flex items-center border-b border-border-subtle px-3"
        cmdk-input-wrapper=""
      >
        <Search className="w-5 h-5 text-text-tertiary mr-2" />
        <Command.Input
          placeholder="Search papers by title, author, or year..."
          autoFocus
        />
      </div>}

      <Command.List className={clipPaper ? "hidden" : undefined}>
        {!clipPaper && <>
        <Command.Empty role="status" aria-live="polite">
          {loading ? "Loading library..." : "No papers found."}
        </Command.Empty>

        <Command.Group heading="Library">
          {papers.map((paper) => (
            <Command.Item
              key={paper.id}
              value={`${paper.title} ${paper.authors?.join(" ") || ""} ${extractYear(paper.publication_date)}`}
              onSelect={() => handleSelect(paper)}
            >
              <BookOpen className="w-4 h-4 text-primary-500 shrink-0" />
              <div className="flex flex-col overflow-hidden">
                <span className="truncate font-medium">{paper.title}</span>
                <span className="text-xs text-text-tertiary truncate">
                  {paper.authors?.join(", ") || "Unknown Author"} •{" "}
                  {extractYear(paper.publication_date)}
                </span>
              </div>
            </Command.Item>
          ))}
        </Command.Group>
        </>}
      </Command.List>
    </Command.Dialog>
  );
}

/** A pressed/unpressed option above the paper list; its keys stay out of cmdk. */
function OptionToggle({ pressed, onToggle, children }: { readonly pressed: boolean; readonly onToggle: () => void; readonly children: string }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      className="rounded border border-border-moderate px-2 py-1 text-small aria-pressed:bg-primary-500 aria-pressed:text-bg-base"
      onClick={onToggle}
      onKeyDown={(event) => {
        if (event.key !== "Escape") event.stopPropagation();
      }}
    >{children}</button>
  );
}
