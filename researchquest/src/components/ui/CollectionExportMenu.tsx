import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Download, FileJson, FileText, Table } from "lucide-react";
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
  | { iconLabel?: string; paperScope?: never; onExport: (format: StandardFormat) => void }
  | { iconLabel?: never; paperScope: "all" | "filtered"; onExport: (format: ExportFormat) => void };

export function CollectionExportMenu(props: Props) {
  const { iconLabel, paperScope } = props;
  return (
    <DropdownMenu.Root>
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
          {(paperScope ? paperFormats : standardFormats).map((format) => {
            const { label, Icon } = entries[format];
            return (
              <DropdownMenu.Item
                key={format}
                onSelect={() => {
                  if (format !== "bibtex") props.onExport(format);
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
