import { useRef, useState } from "react";
import { useDismissDuringRouteRecovery } from "../layout/KeepAliveRecoveryContext";
import { EvidenceClipForm } from "./EvidenceClipForm";
import { Command } from "cmdk";
import { useShallow } from "zustand/react/shallow";
import { BookOpen, Search } from "lucide-react";
import { usePapers } from "../../hooks/usePapers";
import { useAppStore } from "../../store/appStore";
import { extractYear } from "../../utils/citation";
import { displayAuthors, parseAuthorName } from "../../utils/authorName";
import type { Paper } from "../../types/database";
// The dialog's styles; otherwise only present once the command palette has loaded.
import "../layout/CommandPalette.css";

interface CitationPickerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (citation: string, paper: Paper, append?: boolean, replaceSelection?: boolean) => void | boolean;
  onSelectCluster?: (papers: readonly Paper[], replaceSelection?: boolean) => boolean;
  /** The editor has selected text, which is kept unless the user asks to replace it. */
  hasSelection?: boolean;
}

export function CitationPicker({
  open,
  onOpenChange,
  onSelect,
  onSelectCluster,
  hasSelection,
}: CitationPickerProps) {
  const userId = useAppStore(useShallow((state) => state.user?.id));
  const { papers, loading } = usePapers(userId);

  const [capture, setCapture] = useState(false);
  const [clipPaper, setClipPaper] = useState<Paper | null>(null);
  const [replace, setReplace] = useState(false);
  const [multi, setMulti] = useState(false);
  const [selected, setSelected] = useState<Paper[]>([]);
  const searchRef = useRef<HTMLInputElement>(null);
  const recovering = useDismissDuringRouteRecovery(open, () => onOpenChange(false));
  const handleSelect = (paper: Paper) => {
    if (recovering) return;
    if (capture) {
      setClipPaper(paper);
      return;
    }
    if (multi) {
      setSelected(current => current.some(item => item.id === paper.id)
        ? current.filter(item => item.id !== paper.id) : [...current, paper]);
      return;
    }
    const year = extractYear(paper.publication_date);

    const first = paper.authors?.[0];
    const firstAuthor = (first && parseAuthorName(first).family) || "Anonymous";

    const authorText =
      paper.authors?.length > 1 ? `${firstAuthor} et al.` : firstAuthor;
    const citationText = `(${authorText}, ${year})`;
    const link = paper.doi
      ? `https://doi.org/${paper.doi}`
      : paper.source_url || "";

    // Markdown link format: [(Smith et al., 2023)](https://doi.org/...)
    // If no link, just text: (Smith et al., 2023)
    const markdownCitation = link ? `[${citationText}](${link})` : citationText;

    if (onSelect(markdownCitation, paper, false, replace) !== false) onOpenChange(false);
  };

  return (
    <Command.Dialog
      open={open && !recovering}
      onOpenChange={(next) => { if (!recovering) onOpenChange(next); }}
      label="Insert Citation"
      style={multi ? { maxHeight: "calc(100dvh - 2rem)", overflowY: "auto" } : undefined}
    >
      {clipPaper && (
        <EvidenceClipForm
          paper={clipPaper}
          onCancel={() => setClipPaper(null)}
          onInsert={(clip) => {
            if (recovering) return false;
            if (onSelect(clip, clipPaper, true) === false) return false;
            onOpenChange(false);
            return true;
          }}
        />
      )}
      {!clipPaper && <div className="px-3 pt-3">
        <div className="flex flex-wrap gap-2">
          <OptionToggle pressed={capture} onToggle={() => { setCapture(!capture); setMulti(false); setSelected([]); }}>Capture evidence clip</OptionToggle>
          {onSelectCluster && !capture && (
            <OptionToggle pressed={multi} onToggle={() => { setMulti(!multi); setSelected([]); }}>Select multiple papers</OptionToggle>
          )}
          {hasSelection && !capture && (
            <OptionToggle pressed={replace} onToggle={() => setReplace(!replace)}>Replace selected text</OptionToggle>
          )}
        </div>
        {capture && <p className="py-1 text-caption">Choose a paper to clip.</p>}
        {multi && !capture && (
          <div className="space-y-2 py-2">
            <p className="text-caption">Choose papers in citation order, then insert them together.</p>
            <p className="text-small" role="status">{selected.length} selected</p>
            <ul className="max-h-28 space-y-1 overflow-y-auto" aria-label="Selected papers">
              {selected.map(paper => (
                <li key={paper.id} className="flex items-center justify-between gap-2">
                  <span className="min-w-0 break-words text-small">{paper.title}</span>
                  <button type="button" className="shrink-0 rounded border border-border-moderate px-2 py-1 text-small"
                    aria-label={`Remove ${paper.title}`}
                    onClick={() => { setSelected(current => current.filter(item => item.id !== paper.id)); searchRef.current?.focus(); }}
                    onKeyDown={event => { if (event.key !== "Escape") event.stopPropagation(); }}>
                    Remove
                  </button>
                </li>
              ))}
            </ul>
            <button type="button" disabled={!selected.length}
              className="rounded bg-primary-500 px-3 py-2 text-small text-bg-base disabled:opacity-50"
              onKeyDown={event => { if (event.key !== "Escape") event.stopPropagation(); }}
              onClick={() => { if (!recovering && selected.length && onSelectCluster?.(selected, replace)) onOpenChange(false); }}>
              Insert citation cluster
            </button>
          </div>
        )}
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
          ref={searchRef}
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
              value={`${paper.title} ${displayAuthors(paper.authors ?? [])} ${extractYear(paper.publication_date)} ${paper.id}`}
              onSelect={() => handleSelect(paper)}
            >
              <BookOpen className="w-4 h-4 text-primary-500 shrink-0" />
              <div className="flex flex-col overflow-hidden">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="truncate font-medium">{paper.title}</span>
                  {multi && selected.some(item => item.id === paper.id) && <span className="shrink-0 text-small">Selected</span>}
                </span>
                <span className="text-xs text-text-tertiary truncate">
                  {displayAuthors(paper.authors ?? []) || "Unknown Author"} •{" "}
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
