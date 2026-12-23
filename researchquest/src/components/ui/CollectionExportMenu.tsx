import { useState } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { CalendarDays, Check, Download, FileJson, FileText, Table } from "lucide-react";
import { Button } from "./button";
import { cn } from "../../lib/utils";
import type { CitationStyle } from "../../utils/citation";

const standardFormats = ["markdown", "csv", "json"] as const;
const paperFormats = ["markdown", "bibtex", "ris", "references", "csv", "json"] as const;
type StandardFormat = (typeof standardFormats)[number];
export type PaperExportFormat = (typeof paperFormats)[number];

const entries = {
  markdown: { label: "Markdown (.md)", Icon: FileText },
  bibtex: { label: "BibTeX (.bib)", Icon: FileText },
  ris: { label: "RIS (.ris)", Icon: FileText },
  references: { label: "References (.md)", Icon: FileText },
  csv: { label: "CSV (.csv)", Icon: Table },
  json: { label: "JSON (.json)", Icon: FileJson },
};

const styles = { apa: "APA", mla: "MLA", chicago: "Chicago", harvard: "Harvard" };

export type PaperExportScope = "all" | "filtered" | "selected";

export interface PaperExportPreview {
  /** Search and filters in force, in words. Empty when the list is unfiltered. */
  filters: string[];
  filteredCount: number;
  totalCount: number;
  /** Older papers exist that have not been loaded into the library yet. */
  partial: boolean;
}

/** The menu over an explicit selection: there is no scope left to choose. */
export interface PaperSelectionPreview {
  selectedCount: number;
}

type Props =
  | {
      iconLabel?: string;
      papers?: never;
      /** Row sets to choose between, described with their counts. The first is preselected. */
      scopes?: string[];
      /** Offered only where rows have dates. */
      onCalendar?: (scope: number) => void;
      onExport: (format: StandardFormat, scope: number) => void;
    }
  | {
      iconLabel?: never;
      scopes?: never;
      onCalendar?: never;
      papers: PaperExportPreview | PaperSelectionPreview;
      onExport: (format: PaperExportFormat, scope: PaperExportScope, style: CitationStyle) => void;
    };

const ITEM = "flex cursor-pointer items-center gap-2 rounded-control px-3 py-2 text-small outline-hidden hover:bg-bg-elevated";
const note = "px-3 py-1.5 text-xs text-text-secondary";
const count = (n: number) => `${n} ${n === 1 ? "paper" : "papers"}`;

/** Which rows to export. Choosing one keeps the menu open for the format. */
function ScopeChoice({ label, value, onChange, options }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: (readonly [value: string, text: string])[];
}) {
  return (
    <>
      <DropdownMenu.RadioGroup aria-label={label} value={value} onValueChange={onChange}>
        {options.map(([option, text]) => (
          <DropdownMenu.RadioItem
            key={option}
            value={option}
            onSelect={(event) => event.preventDefault()}
            className="relative cursor-pointer rounded-control py-2 pl-9 pr-3 text-small text-text-primary outline-hidden focus:bg-bg-elevated"
          >
            <DropdownMenu.ItemIndicator className="absolute left-3 top-2.5">
              <Check className="h-4 w-4" aria-hidden="true" />
            </DropdownMenu.ItemIndicator>
            {text}
          </DropdownMenu.RadioItem>
        ))}
      </DropdownMenu.RadioGroup>
      <DropdownMenu.Separator className="my-1 h-px bg-border-subtle" />
    </>
  );
}

export function CollectionExportMenu(props: Props) {
  const { iconLabel, papers, scopes } = props;
  const [chosen, setChosen] = useState("");
  const [style, setStyle] = useState<CitationStyle>("apa");
  const selection = papers && "selectedCount" in papers ? papers : null;
  const library = papers && "filters" in papers ? papers : null;
  const scope: PaperExportScope = selection
    ? "selected"
    : library?.filters.length && chosen !== "all" ? "filtered" : "all";
  const everything = library?.partial ? "All loaded papers" : "Full library";
  const triggerLabel = selection ? "Export selected" : "Export";
  return (
    // Every opening starts from what is on screen.
    <DropdownMenu.Root onOpenChange={(open) => { if (open) setChosen(""); }}>
      <DropdownMenu.Trigger asChild>
        <Button type="button" variant="outline" size={iconLabel ? "icon" : undefined}
          disabled={selection?.selectedCount === 0}
          title={iconLabel} aria-label={iconLabel}>
          <Download className={iconLabel ? "h-5 w-5" : undefined} aria-hidden="true" />
          {!iconLabel && triggerLabel}
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className={cn("z-dropdown rounded-surface border border-border-subtle bg-bg-surface p-1 shadow-md animate-in fade-in-0 zoom-in-95",
            papers ? "max-h-(--radix-dropdown-menu-content-available-height) w-[280px] overflow-y-auto" : scopes ? "w-[280px]" : "min-w-44")}
          align={iconLabel ? "start" : "end"}
          sideOffset={5}
        >
          {selection && (
            <DropdownMenu.Label className={note}>
              Selected: {count(selection.selectedCount)}
            </DropdownMenu.Label>
          )}
          {library && (library.filters.length > 0 ? (
            <>
              <DropdownMenu.Label className={note}>
                Filtered by {library.filters.join(" · ")}
              </DropdownMenu.Label>
              <ScopeChoice
                label="Papers to export"
                value={scope}
                onChange={setChosen}
                options={[
                  ["filtered", `Current results: ${count(library.filteredCount)}`],
                  ["all", `${everything}: ${count(library.totalCount)}`],
                ]}
              />
            </>
          ) : (
            <DropdownMenu.Label className={note}>
              {everything}: {count(library.totalCount)}
            </DropdownMenu.Label>
          ))}
          {library?.partial && (
            <DropdownMenu.Label className={note}>
              Older papers that are not loaded yet are left out.
            </DropdownMenu.Label>
          )}
          {papers && (
            <>
              <DropdownMenu.Label className={note}>Reference style</DropdownMenu.Label>
              <ScopeChoice
                label="Reference style"
                value={style}
                onChange={(value) => setStyle(value as CitationStyle)}
                options={Object.entries(styles)}
              />
            </>
          )}
          {scopes && (
            <ScopeChoice
              label="Rows to export"
              value={chosen || "0"}
              onChange={setChosen}
              options={scopes.map((text, index) => [String(index), text] as const)}
            />
          )}
          {(papers ? paperFormats : standardFormats).map((format) => {
            const { label, Icon } = entries[format];
            return (
              <DropdownMenu.Item
                key={format}
                onSelect={() => {
                  if (props.papers) props.onExport(format, scope, style);
                  else if (format !== "bibtex" && format !== "ris" && format !== "references") props.onExport(format, Number(chosen));
                }}
                className={cn(
                  ITEM,
                  papers ? "text-text-primary" : "text-text-secondary transition-colors hover:text-text-primary",
                  iconLabel ? "focus-visible:bg-bg-elevated" : "focus:bg-bg-elevated focus-visible:ring-2 focus-visible:ring-focus",
                )}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {label}{format === "references" && `, ${styles[style]}`}{papers && ` — ${scope} papers`}
              </DropdownMenu.Item>
            );
          })}
          {props.onCalendar && (
            <DropdownMenu.Item
              onSelect={() => props.onCalendar?.(Number(chosen))}
              className={cn(ITEM, "text-text-secondary transition-colors hover:text-text-primary focus:bg-bg-elevated focus-visible:ring-2 focus-visible:ring-focus")}
            >
              <CalendarDays className="h-4 w-4" aria-hidden="true" />
              Calendar (.ics)
            </DropdownMenu.Item>
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
