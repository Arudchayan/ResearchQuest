import {
  Bold,
  Italic,
  Heading,
  Code,
  List,
  Link2,
  Quote,
  Copy,
  ClipboardList,
  Download,
  Printer,
  Maximize2,
  Minimize2,
  Columns,
  Eye,
  Pencil,
  MoreHorizontal,
  Search,
  SquareCode,
  ChevronRight,
  TableOfContents,
} from "lucide-react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import type { ViewMode } from "../hooks/useMarkdownEditor";

type FormattingOption = "bold" | "italic" | "code" | "list" | "heading";

interface EditorToolbarProps {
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
}

/** Fence info strings the preview's highlighter knows; "" leaves it to the reader. */
const CODE_LANGUAGES = [
  ["", "Plain text"], ["python", "Python"], ["r", "R"], ["javascript", "JavaScript"], ["typescript", "TypeScript"],
  ["sql", "SQL"], ["bash", "Shell"], ["json", "JSON"], ["yaml", "YAML"], ["c", "C"], ["cpp", "C++"],
  ["java", "Java"], ["go", "Go"], ["rust", "Rust"],
] as const;

const ICON_BUTTON = "rounded-control p-2 text-text-secondary min-h-11 min-w-11 transition-colors md:min-h-0 md:min-w-0 hover:bg-bg-surface hover:text-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2";
const MENU_SURFACE = "z-dropdown rounded-surface border border-border-subtle bg-bg-surface p-1 shadow-md animate-in fade-in-0 zoom-in-95";
const MENU_ITEM = "flex min-h-11 cursor-pointer items-center gap-2 rounded-control px-3 py-2 text-small text-text-primary outline-hidden hover:bg-bg-elevated focus:bg-bg-elevated";

/**
 * Menu content whose items can hand focus to the editor: an action passed to
 * `later` runs after the menu has closed, in place of refocusing the trigger.
 */
function ActionMenuContent({ className, children }: { readonly className: string; readonly children: (later: (action: () => void) => () => void) => ReactNode }) {
  const pending = useRef<(() => void) | null>(null);
  return (
    <DropdownMenu.Portal>
      <DropdownMenu.Content
        className={`${MENU_SURFACE} ${className}`}
        align="end"
        sideOffset={5}
        onCloseAutoFocus={(event) => {
          const action = pending.current;
          if (!action) return;
          pending.current = null;
          event.preventDefault();
          action();
        }}
      >
        {children((action) => () => { pending.current = action; })}
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  );
}

function CodeLanguageItems({ onPick }: { readonly onPick: (language: string) => void }) {
  return CODE_LANGUAGES.map(([language, label]) => (
    <DropdownMenu.Item key={label} className={MENU_ITEM} onSelect={() => onPick(language)}>{label}</DropdownMenu.Item>
  ));
}

const CODE_MENU_SIZE = "max-h-(--radix-dropdown-menu-content-available-height) min-w-[160px] overflow-y-auto";

function CodeBlockMenu({ insertCodeBlock }: { readonly insertCodeBlock: (language: string) => void }) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button type="button" className={ICON_BUTTON} aria-label="Insert code block" title="Insert code block">
          <SquareCode className="h-4 w-4" aria-hidden="true" />
        </button>
      </DropdownMenu.Trigger>
      <ActionMenuContent className={CODE_MENU_SIZE}>
        {(later) => <CodeLanguageItems onPick={(language) => later(() => insertCodeBlock(language))()} />}
      </ActionMenuContent>
    </DropdownMenu.Root>
  );
}

/** Mounted only while the menu is open, so it reads the preview as it is now. */
function OutlineItems({ previewRef, pick }: { readonly previewRef: EditorToolbarProps["previewRef"]; readonly pick: (line: number) => () => void }) {
  const headings = Array.from(previewRef.current?.querySelectorAll<HTMLElement>(":is(h1,h2,h3,h4,h5,h6)[data-line]") ?? []);
  if (headings.length === 0) return <DropdownMenu.Item disabled className={MENU_ITEM}>No headings in this note</DropdownMenu.Item>;
  return headings.map((heading) => (
    <DropdownMenu.Item
      key={heading.id}
      className={MENU_ITEM}
      style={{ paddingLeft: `${Number(heading.tagName[1]) * 0.75}rem` }}
      onSelect={pick(Number(heading.dataset["line"]))}
    >
      {heading.getAttribute("aria-label")}
    </DropdownMenu.Item>
  ));
}

/** The preview's headings, so code that merely looks like one is never listed. */
function OutlineMenu({ previewRef, onJump }: Pick<EditorToolbarProps, "previewRef" | "onJump">) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button type="button" className={ICON_BUTTON} aria-label="Outline" title="Outline">
          <TableOfContents className="h-4 w-4" aria-hidden="true" />
        </button>
      </DropdownMenu.Trigger>
      <ActionMenuContent className={`${CODE_MENU_SIZE} max-w-[min(20rem,90vw)]`}>
        {(later) => <OutlineItems previewRef={previewRef} pick={(line) => later(() => onJump(line))} />}
      </ActionMenuContent>
    </DropdownMenu.Root>
  );
}

const VIEW_OPTIONS: {
  id: ViewMode;
  label: string;
  icon: typeof Pencil;
  description: string;
  shortcut: string;
}[] = [
  { id: "edit", label: "Edit", icon: Pencil, description: "Focus on writing", shortcut: "Shift+Ctrl/Cmd+E" },
  { id: "split", label: "Split", icon: Columns, description: "Side-by-side", shortcut: "Shift+Ctrl/Cmd+S" },
  { id: "preview", label: "Preview", icon: Eye, description: "Full width preview", shortcut: "Shift+Ctrl/Cmd+P" },
];

function handleLayoutKeyDown(
  event: KeyboardEvent<HTMLButtonElement>,
  index: number,
  setViewMode: (mode: ViewMode) => void,
) {
  const step =
    event.key === "ArrowRight" || event.key === "ArrowDown"
      ? 1
      : event.key === "ArrowLeft" || event.key === "ArrowUp"
        ? -1
        : 0;
  if (step === 0) return;
  event.preventDefault();
  const next = VIEW_OPTIONS[(index + step + VIEW_OPTIONS.length) % VIEW_OPTIONS.length];
  if (!next) return;
  setViewMode(next.id);
  const radios = event.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role="radio"]');
  radios?.[(index + step + VIEW_OPTIONS.length) % VIEW_OPTIONS.length]?.focus();
}

export function EditorToolbar({
  applyFormatting,
  handleCopyMarkdown,
  handleCopyRichText,
  openLinkDialog,
  setCitationPickerOpen,
  handleExport,
  handlePrint,
  handleFind,
  insertCodeBlock,
  isZenMode,
  toggleZenMode,
  viewMode,
  setViewMode,
  previewRef,
  onJump,
  onRead,
}: EditorToolbarProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle bg-bg-elevated px-4 py-3 sm:px-6">
      <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
        <ToolbarButton onClick={() => applyFormatting("bold")} icon={Bold} label="Bold" shortcut="Ctrl/Cmd+B" />
        <ToolbarButton onClick={() => applyFormatting("italic")} icon={Italic} label="Italic" shortcut="Ctrl/Cmd+I" />
        <ToolbarButton onClick={() => applyFormatting("heading")} icon={Heading} label="Toggle Heading" shortcut="Ctrl/Cmd+Shift+H" />
        <ToolbarButton onClick={() => applyFormatting("code")} icon={Code} label="Inline code" shortcut="Ctrl/Cmd+Shift+C" />
        <ToolbarButton onClick={() => applyFormatting("list")} icon={List} label="Bulleted list" shortcut="Ctrl/Cmd+Shift+L" />

        <div className="hidden md:flex md:items-center md:gap-1">
          <Divider />
          <ToolbarButton onClick={handleCopyMarkdown} icon={Copy} label="Copy Markdown" />
          <ToolbarButton onClick={handleCopyRichText} icon={ClipboardList} label="Copy Rich Text" />
          <Divider />
          <ToolbarButton onClick={openLinkDialog} icon={Link2} label="Insert link" shortcut="Ctrl/Cmd+Shift+K" />
          <ToolbarButton onClick={() => setCitationPickerOpen(true)} icon={Quote} label="Insert Citation" shortcut="Ctrl/Cmd+Shift+R" />
          <CodeBlockMenu insertCodeBlock={insertCodeBlock} />
          <Divider />
          <ToolbarButton onClick={handleFind} icon={Search} label="Find and replace" shortcut="Ctrl/Cmd+F" />
          <Divider />
          <ToolbarButton onClick={handleExport} icon={Download} label="Export to Markdown" />
          <ToolbarButton onClick={handlePrint} icon={Printer} label="Print Note" />
          <Divider />
          <ToolbarButton
            onClick={toggleZenMode}
            icon={isZenMode ? Minimize2 : Maximize2}
            label={isZenMode ? "Exit Zen Mode" : "Enter Zen Mode"}
            shortcut="Ctrl/Cmd+Shift+F"
            active={isZenMode}
          />
        </div>

        <div className="md:hidden">
          <MoreMenu
            openLinkDialog={openLinkDialog}
            handleCopyMarkdown={handleCopyMarkdown}
            handleCopyRichText={handleCopyRichText}
            setCitationPickerOpen={setCitationPickerOpen}
            handleExport={handleExport}
            handlePrint={handlePrint}
            handleFind={handleFind}
            insertCodeBlock={insertCodeBlock}
            isZenMode={isZenMode}
            toggleZenMode={toggleZenMode}
          />
        </div>
      </div>

      <div className="flex items-center gap-2">
        {onRead && <button type="button" className={`${ICON_BUTTON} flex items-center gap-1 text-small`} onClick={event => onRead(event.currentTarget)}><Eye className="h-4 w-4" aria-hidden="true" />Read note</button>}
        <OutlineMenu previewRef={previewRef} onJump={onJump} />
        <span className="text-caption text-text-tertiary hidden xl:inline">Layout</span>
        <div className="inline-flex rounded-md border border-border-subtle overflow-hidden" role="radiogroup" aria-label="Editor layout">
          {VIEW_OPTIONS.map(({ id, label, icon: Icon, shortcut }, index) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={viewMode === id}
              aria-label={label}
              tabIndex={viewMode === id ? 0 : -1}
              onKeyDown={(event) => handleLayoutKeyDown(event, index, setViewMode)}
              onClick={() => setViewMode(id)}
              className={`flex min-h-11 items-center gap-2 px-3 py-2 text-small transition-colors md:min-h-0 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2 ${
                viewMode === id ? "bg-primary-500 text-bg-base" : "text-text-secondary hover:bg-bg-surface hover:text-text-primary"
              }`}
              title={`${label} (${shortcut})`}
            >
              <Icon className="w-4 h-4" />
              <span className="hidden sm:inline">{label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

interface MoreMenuProps {
  openLinkDialog: () => void;
  handleCopyMarkdown: () => void;
  handleCopyRichText: () => void;
  setCitationPickerOpen: (open: boolean) => void;
  handleExport: () => void;
  handlePrint: () => void;
  handleFind: () => void;
  insertCodeBlock: (language: string) => void;
  isZenMode: boolean;
  toggleZenMode: () => void;
}

function MoreMenu({
  openLinkDialog,
  handleCopyMarkdown,
  handleCopyRichText,
  setCitationPickerOpen,
  handleExport,
  handlePrint,
  handleFind,
  insertCodeBlock,
  isZenMode,
  toggleZenMode,
}: MoreMenuProps) {
  // The languages replace the menu's items: a side submenu does not fit a phone.
  const [pickingLanguage, setPickingLanguage] = useState(false);
  return (
    <DropdownMenu.Root onOpenChange={() => setPickingLanguage(false)}>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          className="rounded-control p-2 text-text-secondary min-h-11 min-w-11 transition-colors hover:bg-bg-surface hover:text-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
          aria-label="More actions"
          title="More actions"
        >
          <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
        </button>
      </DropdownMenu.Trigger>
      <ActionMenuContent className={pickingLanguage ? CODE_MENU_SIZE : "min-w-[220px]"}>
        {(later) => pickingLanguage ? (
          <>
            <DropdownMenu.Label className="px-3 py-2 text-caption text-text-tertiary">Code block language</DropdownMenu.Label>
            <CodeLanguageItems onPick={(language) => later(() => insertCodeBlock(language))()} />
          </>
        ) : (
          <>
            <MoreMenuItem icon={Link2} label="Insert link" shortcut="Ctrl/Cmd+Shift+K" onSelect={later(openLinkDialog)} />
            <MoreMenuItem icon={Copy} label="Copy Markdown" onSelect={handleCopyMarkdown} />
            <MoreMenuItem icon={ClipboardList} label="Copy Rich Text" onSelect={handleCopyRichText} />
            <MoreMenuItem icon={Quote} label="Insert Citation" shortcut="Ctrl/Cmd+Shift+R" onSelect={later(() => setCitationPickerOpen(true))} />
            <DropdownMenu.Item
              className={MENU_ITEM}
              onSelect={(event) => {
                event.preventDefault();
                setPickingLanguage(true);
              }}
            >
              <SquareCode className="h-4 w-4" aria-hidden="true" />
              <span className="flex-1">Insert code block</span>
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </DropdownMenu.Item>
            <MoreMenuItem icon={Search} label="Find and replace" shortcut="Ctrl/Cmd+F" onSelect={later(handleFind)} />
            <MoreMenuItem icon={Download} label="Export to Markdown" onSelect={handleExport} />
            <MoreMenuItem icon={Printer} label="Print Note" onSelect={handlePrint} />
            <MoreMenuItem
              icon={isZenMode ? Minimize2 : Maximize2}
              label={isZenMode ? "Exit Zen Mode" : "Enter Zen Mode"}
              shortcut="Ctrl/Cmd+Shift+F"
              active={isZenMode}
              onSelect={toggleZenMode}
            />
          </>
        )}
      </ActionMenuContent>
    </DropdownMenu.Root>
  );
}

interface MoreMenuItemProps {
  readonly icon: typeof Bold;
  readonly label: string;
  readonly shortcut?: string;
  readonly active?: boolean;
  readonly onSelect: () => void;
}

function MoreMenuItem({ icon: Icon, label, shortcut, active, onSelect }: MoreMenuItemProps) {
  return (
    <DropdownMenu.Item
      onSelect={onSelect}
      className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-control px-3 py-2 text-small text-text-primary outline-hidden hover:bg-bg-elevated focus:bg-bg-elevated ${active ? "bg-primary-50 text-text-primary" : ""}`}
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
      <span className="flex-1">{label}</span>
      {shortcut && <span className="text-caption text-text-tertiary">{shortcut}</span>}
    </DropdownMenu.Item>
  );
}

interface ToolbarButtonProps {
  readonly onClick: () => void;
  readonly icon: typeof Bold;
  readonly label: string;
  readonly shortcut?: string;
  readonly active?: boolean;
}

function ToolbarButton({ onClick, icon: Icon, label, shortcut, active }: ToolbarButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-control p-2 text-text-secondary min-h-11 min-w-11 transition-colors md:min-h-0 md:min-w-0 hover:bg-bg-surface hover:text-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2 ${active ? "bg-primary-50 text-text-primary" : ""}`}
      aria-label={shortcut ? `${label} (${shortcut})` : label}
      title={shortcut ? `${label} (${shortcut})` : label}
    >
      <Icon className="h-4 w-4" />
    </button>
  );
}

function Divider() {
  return <div className="w-px h-6 bg-border-subtle mx-1" aria-hidden="true" />;
}
