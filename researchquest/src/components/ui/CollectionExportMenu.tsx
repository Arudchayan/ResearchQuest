import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { useState } from "react";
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

type Props =
  | {
      iconLabel?: string;
      paperScope?: never;
      /** Row sets to choose between; the first is preselected each time the menu opens. */
      scopes?: { label: string; count: number }[];
      onExport: (format: StandardFormat, scope: number) => void;
    }
  | { iconLabel?: never; paperScope: "all" | "filtered"; scopes?: never; onExport: (format: ExportFormat) => void };

export function CollectionExportMenu(props: Props) {
  const { iconLabel, paperScope, scopes } = props;
  const [scope, setScope] = useState(0);
  return (
    <DropdownMenu.Root onOpenChange={(open) => open && setScope(0)}>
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
            paperScope ? "min-w-[220px]" : "min-w-44")}
          align={iconLabel ? "start" : "end"}
          sideOffset={5}
        >
          {scopes && (
            <DropdownMenu.RadioGroup
              aria-label="Rows to export"
              value={String(scope)}
              onValueChange={(value) => setScope(Number(value))}
              className="mb-1 border-b border-border-subtle pb-1"
            >
              {scopes.map(({ label, count }, index) => (
                <DropdownMenu.RadioItem
                  key={label}
                  value={String(index)}
                  // Choosing rows keeps the menu open for the format.
                  onSelect={(event) => event.preventDefault()}
                  className="relative cursor-pointer rounded-control py-2 pl-9 pr-3 text-small text-text-primary outline-hidden hover:bg-bg-elevated focus:bg-bg-elevated focus-visible:ring-2 focus-visible:ring-focus"
                >
                  <DropdownMenu.ItemIndicator className="absolute left-3 top-2.5">
                    <Check className="h-4 w-4" aria-hidden="true" />
                  </DropdownMenu.ItemIndicator>
                  {label} ({count})
                </DropdownMenu.RadioItem>
              ))}
            </DropdownMenu.RadioGroup>
          )}
          {(paperScope ? paperFormats : standardFormats).map((format) => {
            const { label, Icon } = entries[format];
            return (
              <DropdownMenu.Item
                key={format}
                onSelect={() => {
                  if (format !== "bibtex") props.onExport(format, scope);
                  else if (props.paperScope) props.onExport(format);
                }}
                className={cn(
                  "flex cursor-pointer items-center gap-2 rounded-control px-3 py-2 text-small outline-hidden hover:bg-bg-elevated",
                  paperScope ? "text-text-primary" : "text-text-secondary transition-colors hover:text-text-primary",
                  iconLabel ? "focus-visible:bg-bg-elevated" : "focus:bg-bg-elevated focus-visible:ring-2 focus-visible:ring-focus",
                )}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {label}{paperScope && ` — ${paperScope} papers`}
              </DropdownMenu.Item>
            );
          })}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
