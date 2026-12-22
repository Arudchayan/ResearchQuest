import { useState } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Check, Download, FileJson, FileText, Table } from "lucide-react";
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
  | { iconLabel?: string; papers?: never; onExport: (format: StandardFormat) => void }
  | {
      iconLabel?: never;
      papers: PaperExportPreview | PaperSelectionPreview;
      onExport: (format: PaperExportFormat, scope: PaperExportScope, style: CitationStyle) => void;
    };

const note = "px-3 py-1.5 text-xs text-text-secondary";
const count = (n: number) => `${n} ${n === 1 ? "paper" : "papers"}`;

export function CollectionExportMenu(props: Props) {
  const { iconLabel, papers } = props;
  const [chosen, setChosen] = useState<PaperExportScope>("filtered");
  const [style, setStyle] = useState<CitationStyle>("apa");
  const selection = papers && "selectedCount" in papers ? papers : null;
  const library = papers && "filters" in papers ? papers : null;
  const scope: PaperExportScope = selection ? "selected" : library?.filters.length ? chosen : "all";
  const everything = library?.partial ? "All loaded papers" : "Full library";
  const triggerLabel = selection ? "Export selected" : "Export";
  return (
    // Every opening starts from what is on screen.
    <DropdownMenu.Root onOpenChange={(open) => { if (open) setChosen("filtered"); }}>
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
            papers ? "max-h-(--radix-dropdown-menu-content-available-height) w-[280px] overflow-y-auto" : "min-w-44")}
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
              <DropdownMenu.RadioGroup
                aria-label="Papers to export"
                value={scope}
                onValueChange={(value) => setChosen(value as PaperExportScope)}
              >
                {([
                  ["filtered", "Current results", library.filteredCount],
                  ["all", everything, library.totalCount],
                ] as const).map(([value, label, total]) => (
                  <DropdownMenu.RadioItem
                    key={value}
                    value={value}
                    onSelect={(event) => event.preventDefault()}
                    className="relative cursor-pointer rounded-control py-2 pl-9 pr-3 text-small text-text-primary outline-hidden focus:bg-bg-elevated"
                  >
                    <DropdownMenu.ItemIndicator className="absolute left-3 top-2.5">
                      <Check className="h-4 w-4" aria-hidden="true" />
                    </DropdownMenu.ItemIndicator>
                    {label}: {count(total)}
                  </DropdownMenu.RadioItem>
                ))}
              </DropdownMenu.RadioGroup>
              <DropdownMenu.Separator className="my-1 h-px bg-border-subtle" />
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
              <DropdownMenu.RadioGroup
                aria-label="Reference style"
                className="flex gap-1 px-2 pb-1"
                value={style}
                onValueChange={(value) => setStyle(value as CitationStyle)}
              >
                {Object.entries(styles).map(([value, label]) => (
                  <DropdownMenu.RadioItem
                    key={value}
                    value={value}
                    onSelect={(event) => event.preventDefault()}
                    className="min-h-11 flex-1 cursor-pointer content-center rounded-control border border-border-subtle px-1 text-center text-xs text-text-secondary outline-hidden focus:bg-bg-elevated focus:ring-2 focus:ring-focus data-[state=checked]:border-primary-500 data-[state=checked]:font-semibold data-[state=checked]:text-text-primary md:min-h-8"
                  >
                    {label}
                  </DropdownMenu.RadioItem>
                ))}
              </DropdownMenu.RadioGroup>
            </>
          )}
          {(papers ? paperFormats : standardFormats).map((format) => {
            const { label, Icon } = entries[format];
            return (
              <DropdownMenu.Item
                key={format}
                onSelect={() => {
                  if (props.papers) props.onExport(format, scope, style);
                  else if (format !== "bibtex" && format !== "ris" && format !== "references") props.onExport(format);
                }}
                className={cn(
                  "flex cursor-pointer items-center gap-2 rounded-control px-3 py-2 text-small outline-hidden hover:bg-bg-elevated",
                  papers ? "text-text-primary" : "text-text-secondary transition-colors hover:text-text-primary",
                  iconLabel ? "focus-visible:bg-bg-elevated" : "focus:bg-bg-elevated focus-visible:ring-2 focus-visible:ring-focus",
                )}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {label}{format === "references" && `, ${styles[style]}`}{papers && ` — ${scope} papers`}
              </DropdownMenu.Item>
            );
          })}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
