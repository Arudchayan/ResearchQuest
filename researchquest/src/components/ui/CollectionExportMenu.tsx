import { useState } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Check, Download, FileJson, FileText, Table } from "lucide-react";
import { Button } from "./button";
import { cn } from "../../lib/utils";

const standardFormats = ["markdown", "csv", "json"] as const;
const paperFormats = ["markdown", "bibtex", "csv", "json"] as const;
type StandardFormat = (typeof standardFormats)[number];
type ExportFormat = (typeof paperFormats)[number];

const entries = {
  markdown: { label: "Markdown (.md)", Icon: FileText },
  bibtex: { label: "BibTeX (.bib)", Icon: FileText },
  csv: { label: "CSV (.csv)", Icon: Table },
  json: { label: "JSON (.json)", Icon: FileJson },
};

export type PaperExportScope = "all" | "filtered";

export interface PaperExportPreview {
  /** Search and filters in force, in words. Empty when the list is unfiltered. */
  filters: string[];
  filteredCount: number;
  totalCount: number;
  /** Older papers exist that have not been loaded into the library yet. */
  partial: boolean;
}

type Props =
  | { iconLabel?: string; papers?: never; onExport: (format: StandardFormat) => void }
  | {
      iconLabel?: never;
      papers: PaperExportPreview;
      onExport: (format: ExportFormat, scope: PaperExportScope) => void;
    };

const note = "px-3 py-1.5 text-xs text-text-secondary";
const count = (n: number) => `${n} ${n === 1 ? "paper" : "papers"}`;

export function CollectionExportMenu(props: Props) {
  const { iconLabel, papers } = props;
  const [chosen, setChosen] = useState<PaperExportScope>("filtered");
  const scope: PaperExportScope = papers?.filters.length ? chosen : "all";
  const everything = papers?.partial ? "All loaded papers" : "Full library";
  return (
    // Every opening starts from what is on screen.
    <DropdownMenu.Root onOpenChange={(open) => { if (open) setChosen("filtered"); }}>
      <DropdownMenu.Trigger asChild>
        <Button type="button" variant="outline" size={iconLabel ? "icon" : undefined}
          title={iconLabel} aria-label={iconLabel}>
          <Download className={iconLabel ? "h-5 w-5" : undefined} aria-hidden="true" />
          {!iconLabel && "Export"}
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className={cn("z-dropdown rounded-surface border border-border-subtle bg-bg-surface p-1 shadow-md animate-in fade-in-0 zoom-in-95",
            papers ? "w-[280px]" : "min-w-44")}
          align={iconLabel ? "start" : "end"}
          sideOffset={5}
        >
          {papers && (papers.filters.length > 0 ? (
            <>
              <DropdownMenu.Label className={note}>
                Filtered by {papers.filters.join(" · ")}
              </DropdownMenu.Label>
              <DropdownMenu.RadioGroup
                aria-label="Papers to export"
                value={scope}
                onValueChange={(value) => setChosen(value as PaperExportScope)}
              >
                {([
                  ["filtered", "Current results", papers.filteredCount],
                  ["all", everything, papers.totalCount],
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
              {everything}: {count(papers.totalCount)}
            </DropdownMenu.Label>
          ))}
          {papers?.partial && (
            <DropdownMenu.Label className={note}>
              Older papers that are not loaded yet are left out.
            </DropdownMenu.Label>
          )}
          {(papers ? paperFormats : standardFormats).map((format) => {
            const { label, Icon } = entries[format];
            return (
              <DropdownMenu.Item
                key={format}
                onSelect={() => {
                  if (props.papers) props.onExport(format, scope);
                  else if (format !== "bibtex") props.onExport(format);
                }}
                className={cn(
                  "flex cursor-pointer items-center gap-2 rounded-control px-3 py-2 text-small outline-hidden hover:bg-bg-elevated",
                  papers ? "text-text-primary" : "text-text-secondary transition-colors hover:text-text-primary",
                  iconLabel ? "focus-visible:bg-bg-elevated" : "focus:bg-bg-elevated focus-visible:ring-2 focus-visible:ring-focus",
                )}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {label}{papers && ` — ${scope} papers`}
              </DropdownMenu.Item>
            );
          })}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
