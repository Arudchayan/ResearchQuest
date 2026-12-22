import { useState } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { CalendarDays, Check, Download, FileJson, FileText, Table } from "lucide-react";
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
      papers: PaperExportPreview;
      onExport: (format: ExportFormat, scope: PaperExportScope) => void;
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
  const scope: PaperExportScope = papers?.filters.length && chosen !== "all" ? "filtered" : "all";
  const everything = papers?.partial ? "All loaded papers" : "Full library";
  return (
    // Every opening starts from what is on screen.
    <DropdownMenu.Root onOpenChange={(open) => { if (open) setChosen(""); }}>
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
            papers || scopes ? "w-[280px]" : "min-w-44")}
          align={iconLabel ? "start" : "end"}
          sideOffset={5}
        >
          {papers && (papers.filters.length > 0 ? (
            <>
              <DropdownMenu.Label className={note}>
                Filtered by {papers.filters.join(" · ")}
              </DropdownMenu.Label>
              <ScopeChoice
                label="Papers to export"
                value={scope}
                onChange={setChosen}
                options={[
                  ["filtered", `Current results: ${count(papers.filteredCount)}`],
                  ["all", `${everything}: ${count(papers.totalCount)}`],
                ]}
              />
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
                  if (props.papers) props.onExport(format, scope);
                  else if (format !== "bibtex") props.onExport(format, Number(chosen));
                }}
                className={cn(
                  ITEM,
                  papers ? "text-text-primary" : "text-text-secondary transition-colors hover:text-text-primary",
                  iconLabel ? "focus-visible:bg-bg-elevated" : "focus:bg-bg-elevated focus-visible:ring-2 focus-visible:ring-focus",
                )}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {label}{papers && ` — ${scope} papers`}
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
