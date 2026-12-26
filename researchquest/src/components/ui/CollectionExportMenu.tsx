import { useState } from "react";
import { CalendarDays, Download, FileJson, FileText, Table } from "lucide-react";

import type { CitationStyle } from "../../utils/citation";
import type { PaperExportFormat } from "../../utils/paperExport";
import { Button } from "./button";
import { IconButton } from "./IconButton";
import { Menu, MenuItem, MenuLabel, MenuRadioGroup, MenuSeparator } from "./Menu";

const standardFormats = ["markdown", "csv", "json"] as const;
const paperFormats = ["markdown", "bibtex", "ris", "references", "csv", "json"] as const;
type StandardFormat = (typeof standardFormats)[number];

const entries = {
  markdown: { label: "Markdown (.md)", icon: <FileText aria-hidden="true" /> },
  bibtex: { label: "BibTeX (.bib)", icon: <FileText aria-hidden="true" /> },
  ris: { label: "RIS (.ris)", icon: <FileText aria-hidden="true" /> },
  references: { label: "References (.md)", icon: <FileText aria-hidden="true" /> },
  csv: { label: "CSV (.csv)", icon: <Table aria-hidden="true" /> },
  json: { label: "JSON (.json)", icon: <FileJson aria-hidden="true" /> },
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

export type ExportMenuItemsProps =
  | {
      papers?: never;
      /** Row sets to choose between, described with their counts. The first is preselected. */
      scopes?: string[];
      /** Offered only where rows have dates. */
      onCalendar?: (scope: number) => void;
      onExport: (format: StandardFormat, scope: number) => void;
    }
  | {
      scopes?: never;
      onCalendar?: never;
      papers: PaperExportPreview | PaperSelectionPreview;
      onExport: (format: PaperExportFormat, scope: PaperExportScope, style: CitationStyle) => void;
    };

const count = (n: number) => `${n} ${n === 1 ? "paper" : "papers"}`;

/**
 * What to export and how, as menu items. Put them in a view's More menu:
 * <MenuSub label="Export"><ExportMenuItems … /></MenuSub>. They mount with the
 * menu, so every opening starts from what is on screen.
 */
export function ExportMenuItems(props: ExportMenuItemsProps) {
  const { papers, scopes } = props;
  const [chosen, setChosen] = useState("0");
  const [everything, setEverything] = useState(false);
  const [style, setStyle] = useState<CitationStyle>("apa");
  if (!papers) {
    return (
      <>
        {scopes && (
          <>
            <MenuRadioGroup label="Rows to export" value={chosen} onChange={setChosen}
              options={scopes.map((label, index) => ({ value: String(index), label }))} />
            <MenuSeparator />
          </>
        )}
        {standardFormats.map((format) => (
          <MenuItem key={format} icon={entries[format].icon} onSelect={() => props.onExport(format, Number(chosen))}>
            {entries[format].label}
          </MenuItem>
        ))}
        {props.onCalendar && (
          <MenuItem icon={<CalendarDays aria-hidden="true" />} onSelect={() => props.onCalendar?.(Number(chosen))}>
            Calendar (.ics)
          </MenuItem>
        )}
      </>
    );
  }

  const library = "filters" in papers ? papers : null;
  const scope: PaperExportScope = !library ? "selected" : library.filters.length > 0 && !everything ? "filtered" : "all";
  const all = library && `${library.partial ? "All loaded papers" : "Full library"}: ${count(library.totalCount)}`;
  return (
    <>
      {library && library.filters.length > 0 ? (
        <>
          <MenuLabel>Filtered by {library.filters.join(", ")}</MenuLabel>
          <MenuRadioGroup label="Papers to export" value={scope} onChange={(next) => setEverything(next === "all")}
            options={[
              { value: "filtered", label: `Current results: ${count(library.filteredCount)}` },
              { value: "all", label: all },
            ]} />
          <MenuSeparator />
        </>
      ) : (
        <MenuLabel>{all ?? `Selected: ${count((papers as PaperSelectionPreview).selectedCount)}`}</MenuLabel>
      )}
      {library?.partial && <MenuLabel>Older papers that are not loaded yet are left out.</MenuLabel>}
      {paperFormats.map((format) => (
        <MenuItem key={format} icon={entries[format].icon} onSelect={() => props.onExport(format, scope, style)}>
          {entries[format].label}{format === "references" && `, ${styles[style]}`}
        </MenuItem>
      ))}
      <MenuSeparator />
      <MenuLabel>Reference style</MenuLabel>
      <MenuRadioGroup label="Reference style" value={style} onChange={setStyle}
        options={Object.entries(styles).map(([value, label]) => ({ value: value as CitationStyle, label }))} />
    </>
  );
}

/** The same items behind their own button, for a bar that has no More menu. */
export function CollectionExportMenu({ iconLabel, ...props }: ExportMenuItemsProps & { iconLabel?: string }) {
  const selection = props.papers && "selectedCount" in props.papers ? props.papers : null;
  return (
    <Menu
      align={iconLabel ? "start" : "end"}
      trigger={iconLabel ? (
        <IconButton label={iconLabel}><Download aria-hidden="true" /></IconButton>
      ) : (
        <Button type="button" variant="outline" disabled={selection?.selectedCount === 0}>
          {selection ? "Export selected" : "Export"}
        </Button>
      )}
    >
      <ExportMenuItems {...props} />
    </Menu>
  );
}
