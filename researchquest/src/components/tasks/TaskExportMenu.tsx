import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Download, FileJson, FileText, Table } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import {
  convertTasksToCSV,
  convertTasksToJSON,
  convertTasksToMarkdown,
  downloadFile,
} from "../../utils/export";
import { logger } from "../../utils/logger";
import type { Task } from "../../types/database";

const FORMATS = {
  markdown: { label: "Markdown (.md)", Icon: FileText, extension: "md", type: "text/markdown", convert: convertTasksToMarkdown },
  csv: { label: "CSV (.csv)", Icon: Table, extension: "csv", type: "text/csv", convert: convertTasksToCSV },
  json: { label: "JSON (.json)", Icon: FileJson, extension: "json", type: "application/json", convert: convertTasksToJSON },
} as const;
type Format = keyof typeof FORMATS;

export function TaskExportMenu({ visible }: { visible: Task[] }) {
  const handleExport = (format: Format) => {
    if (visible.length === 0) {
      toast.error("No tasks to export");
      return;
    }
    const { extension, type, convert } = FORMATS[format];
    const timestamp = new Date().toISOString().split("T")[0];
    try {
      downloadFile(convert(visible), `research-tasks-${timestamp}.${extension}`, type);
      toast.success(`Exported ${visible.length} tasks as ${format.toUpperCase()}`);
    } catch (err) {
      logger.error("Export failed", err);
      toast.error("Failed to export tasks");
    }
  };

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button type="button" variant="outline" title="Export tasks">
          <Download aria-hidden="true" />
          <span className="hidden sm:inline">Export</span>
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className="z-dropdown min-w-[180px] rounded-surface border border-border-subtle bg-bg-surface p-1 shadow-md animate-in fade-in-0 zoom-in-95"
          align="end"
          sideOffset={5}
        >
          {(Object.keys(FORMATS) as Format[]).map((format) => {
            const { Icon, label } = FORMATS[format];
            return (
              <DropdownMenu.Item
                key={format}
                onSelect={() => handleExport(format)}
                className="flex cursor-pointer items-center gap-2 rounded-control px-3 py-2 text-small text-text-primary outline-hidden hover:bg-bg-elevated focus:bg-bg-elevated"
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {label}
              </DropdownMenu.Item>
            );
          })}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
