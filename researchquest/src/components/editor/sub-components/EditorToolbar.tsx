import { useRef, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { ArrowLeft, X } from "lucide-react";

import { CITATION_STYLES, type CitationStyle } from "../../../utils/citation";
import { Button } from "../../ui/button";
import { IconButton } from "../../ui/IconButton";
import { Menu, MenuItem, MenuSeparator, MenuSub, RecordMenu } from "../../ui/Menu";
import type { ViewMode } from "../hooks/useMarkdownEditor";

type FormattingOption = "bold" | "italic" | "code" | "list" | "heading";

interface EditorToolbarProps {
  /** The note's title, which names its menu. */
  record: string;
  applyFormatting: (format: FormattingOption) => void;
  handleCopyMarkdown: () => void;
  handleCopyRichText: () => void;
  openLinkDialog: () => void;
  setCitationPickerOpen: (open: boolean) => void;
  handleExport: () => void;
  handlePrint: () => void;
  handleFind: () => void;
  insertCodeBlock: (language: string) => void;
  isZenMode: boolean;
  toggleZenMode: () => void;
  viewMode: ViewMode;
  setViewMode: (mode: ViewMode) => void;
  previewRef: RefObject<HTMLDivElement | null>;
  onJump: (line: number) => void;
  onRead?: (opener: HTMLButtonElement) => void;
  onAddReferences?: (style: CitationStyle) => void;
  /** Present on the notes page: the way back to the list. */
  onClose?: (() => void) | undefined;
  /** The list stays visible next to the note. */
  beside?: boolean | undefined;
  /** What can be done to the note itself, at the end of More. */
  menu?: ReactNode;
}

/** Fence info strings the preview's highlighter knows; "" leaves it to the reader. */
const CODE_LANGUAGES = [
  ["", "Plain text"], ["python", "Python"], ["r", "R"], ["javascript", "JavaScript"], ["typescript", "TypeScript"],
  ["sql", "SQL"], ["bash", "Shell"], ["json", "JSON"], ["yaml", "YAML"], ["c", "C"], ["cpp", "C++"],
  ["java", "Java"], ["go", "Go"], ["rust", "Rust"],
] as const;

const FORMATS = [
  ["bold", "Bold", "Ctrl/⌘+B"], ["italic", "Italic", "Ctrl/⌘+I"], ["heading", "Heading", "Ctrl/⌘+Shift+H"],
  ["list", "Bulleted list", "Ctrl/⌘+Shift+L"], ["code", "Inline code", "Ctrl/⌘+Shift+C"],
] as const;

/** For commands that move focus into the editor: after the menu has let go of it. */
const later = (action: () => void) => () => { window.setTimeout(action, 0); };

/** Mounted only while the menu is open, so it reads the preview as it is now. */
function OutlineItems({ previewRef, onJump }: Pick<EditorToolbarProps, "previewRef" | "onJump">) {
  const headings = Array.from(previewRef.current?.querySelectorAll<HTMLElement>(":is(h1,h2,h3,h4,h5,h6)[data-line]") ?? []);
  if (headings.length === 0) return <MenuItem disabled onSelect={() => {}}>No headings in this note</MenuItem>;
  return headings.map((heading) => (
    <MenuItem key={heading.id} onSelect={later(() => onJump(Number(heading.dataset["line"])))}>
      <span style={{ paddingLeft: `${(Number(heading.tagName[1]) - 1) * 0.75}rem` }}>{heading.getAttribute("aria-label")}</span>
    </MenuItem>
  ));
}

const VIEW_OPTIONS: { id: ViewMode; label: string; shortcut: string }[] = [
  { id: "edit", label: "Edit", shortcut: "Ctrl/⌘+Shift+E" },
  { id: "split", label: "Split", shortcut: "Ctrl/⌘+Shift+S" },
  { id: "preview", label: "Preview", shortcut: "Ctrl/⌘+Shift+P" },
];

function LayoutChoice({ viewMode, setViewMode }: Pick<EditorToolbarProps, "viewMode" | "setViewMode">) {
  const group = useRef<HTMLDivElement>(null);
  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = (index + step + VIEW_OPTIONS.length) % VIEW_OPTIONS.length;
    setViewMode(VIEW_OPTIONS[next]!.id);
    group.current?.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus();
  };
  return (
    <div ref={group} role="radiogroup" aria-label="Editor layout" className="inline-flex shrink-0 rounded-control border border-border-moderate p-px">
      {VIEW_OPTIONS.map(({ id, label, shortcut }, index) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={viewMode === id}
          tabIndex={viewMode === id ? 0 : -1}
          title={`${label} (${shortcut})`}
          onClick={() => setViewMode(id)}
          onKeyDown={(event) => onKeyDown(event, index)}
          className="min-h-7 rounded-sm px-2 text-small text-text-secondary hover:text-text-primary aria-checked:bg-primary-50 aria-checked:font-semibold aria-checked:text-text-primary pointer-coarse:min-h-10.5 forced-colors:aria-checked:bg-[Highlight] forced-colors:aria-checked:text-[HighlightText] forced-colors:forced-color-adjust-none"
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** The one row above a note: back, writing commands, layout, and everything else under More. */
export function EditorToolbar(props: EditorToolbarProps) {
  const { applyFormatting, setCitationPickerOpen, insertCodeBlock, onRead, onAddReferences, onClose, beside, menu } = props;
  const cite = later(() => setCitationPickerOpen(true));
  return (
    <div className="gutter @container shrink-0">
      <div className="flex min-h-13 flex-wrap items-center gap-1 py-1">
        {onClose && !beside && (
          <IconButton label="Back to notes" onClick={onClose} className="-ml-2">
            <ArrowLeft aria-hidden="true" />
          </IconButton>
        )}
        <div className="-ml-3 mr-auto flex items-center first:ml-0">
          <Menu align="start" trigger={<Button type="button" variant="ghost">Format</Button>}>
            {FORMATS.map(([format, name, shortcut]) => (
              <MenuItem key={format} shortcut={shortcut} onSelect={later(() => applyFormatting(format))}>{name}</MenuItem>
            ))}
          </Menu>
          <Button
            type="button"
            variant="ghost"
            className="@max-md:hidden"
            title="Insert citation (Ctrl/⌘+Shift+R)"
            aria-keyshortcuts="Control+Shift+R Meta+Shift+R"
            onClick={() => setCitationPickerOpen(true)}
          >
            Cite
          </Button>
        </div>
        <LayoutChoice viewMode={props.viewMode} setViewMode={props.setViewMode} />
        <RecordMenu record={props.record}>
          <MenuItem shortcut="Ctrl/⌘+Shift+R" onSelect={cite}>Insert citation</MenuItem>
          <MenuItem shortcut="Ctrl/⌘+Shift+K" onSelect={later(props.openLinkDialog)}>Insert link</MenuItem>
          <MenuSub label="Insert code block">
            {CODE_LANGUAGES.map(([language, label]) => (
              <MenuItem key={label} onSelect={later(() => insertCodeBlock(language))}>{label}</MenuItem>
            ))}
          </MenuSub>
          {onAddReferences && (
            <MenuSub label="Add reference list">
              {(Object.keys(CITATION_STYLES) as CitationStyle[]).map((style) => (
                <MenuItem key={style} onSelect={later(() => onAddReferences(style))}>{CITATION_STYLES[style]}</MenuItem>
              ))}
            </MenuSub>
          )}
          <MenuItem shortcut="Ctrl/⌘+F" onSelect={later(props.handleFind)}>Find and replace</MenuItem>
          <MenuSeparator />
          <MenuSub label="Outline">
            <OutlineItems previewRef={props.previewRef} onJump={props.onJump} />
          </MenuSub>
          {/* MenuItem has put focus back on the More button, which is where the reader returns it. */}
          {onRead && <MenuItem onSelect={() => onRead(document.activeElement as HTMLButtonElement)}>Read note</MenuItem>}
          <MenuItem shortcut="Ctrl/⌘+Shift+F" onSelect={props.toggleZenMode}>{props.isZenMode ? "Leave focus mode" : "Focus mode"}</MenuItem>
          <MenuSub label="Copy or export">
            <MenuItem onSelect={props.handleCopyMarkdown}>Copy Markdown</MenuItem>
            <MenuItem onSelect={props.handleCopyRichText}>Copy rich text</MenuItem>
            <MenuItem onSelect={props.handleExport}>Export to Markdown</MenuItem>
            <MenuItem onSelect={props.handlePrint}>Print note</MenuItem>
          </MenuSub>
          {menu}
        </RecordMenu>
        {onClose && beside && (
          <IconButton label="Close" onClick={onClose} className="-mr-2">
            <X aria-hidden="true" />
          </IconButton>
        )}
      </div>
    </div>
  );
}
