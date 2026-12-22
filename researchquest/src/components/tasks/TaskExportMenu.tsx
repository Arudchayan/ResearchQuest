import { useState } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Check, Download, FileJson, FileText, Table } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import {
  convertTasksToCSV,
  convertTasksToJSON,
  convertTasksToMarkdown,
  downloadFile,
} from "../../utils/export";
import { logger } from "../../utils/logger";
import { todayKey } from "../../utils/time";
import type { Task } from "../../types/database";

const FORMATS = {
  markdown: { label: "Markdown (.md)", Icon: FileText, extension: "md", type: "text/markdown", convert: convertTasksToMarkdown },
  csv: { label: "CSV (.csv)", Icon: Table, extension: "csv", type: "text/csv", convert: convertTasksToCSV },
  json: { label: "JSON (.json)", Icon: FileJson, extension: "json", type: "application/json", convert: convertTasksToJSON },
} as const;
type Format = keyof typeof FORMATS;
type Scope = "shown" | "all";

const ITEM = "flex cursor-pointer items-center gap-2 rounded-control px-3 py-2 text-small text-text-primary outline-hidden hover:bg-bg-elevated focus:bg-bg-elevated";

/** `shown` is the filtered list on screen; `all` is every task, in the same order. */
export function TaskExportMenu({ shown, all }: { shown: Task[]; all: Task[] }) {
  const [scope, setScope] = useState<Scope>("shown");

  const handleExport = (format: Format) => {
    const tasks = scope === "all" ? all : shown;
    if (tasks.length === 0) {
      toast.error("No tasks to export");
      return;
    }
    const { extension, type, convert } = FORMATS[format];
    try {
      downloadFile(convert(tasks), `research-tasks-${scope}-${todayKey()}.${extension}`, type);
      const what = `${tasks.length} ${scope === "all" ? "tasks (all)" : "shown tasks"}`;
      toast.success(`Exported ${what} as ${format.toUpperCase()}`);
    } catch (err) {
      logger.error("Export failed", err);
      toast.error("Failed to export tasks");
    }
  };

  return (
    <DropdownMenu.Root onOpenChange={(open) => { if (open) setScope("shown"); }}>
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
          <DropdownMenu.RadioGroup value={scope} onValueChange={(value) => setScope(value as Scope)} aria-label="Export scope">
            {([["shown", `Shown tasks (${shown.length})`], ["all", `All tasks (${all.length})`]] as const).map(([value, label]) => (
              // Choosing a scope keeps the menu open for the format choice.
              <DropdownMenu.RadioItem key={value} value={value} onSelect={(event) => event.preventDefault()} className={ITEM}>
                <span className="inline-flex h-4 w-4 items-center justify-center">
                  <DropdownMenu.ItemIndicator>
                    <Check className="h-4 w-4" aria-hidden="true" />
                  </DropdownMenu.ItemIndicator>
                </span>
                {label}
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
          <DropdownMenu.Separator className="my-1 h-px bg-border-subtle" />
          {(Object.keys(FORMATS) as Format[]).map((format) => {
            const { Icon, label } = FORMATS[format];
            return (
              <DropdownMenu.Item
                key={format}
                onSelect={() => handleExport(format)}
                className={ITEM}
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
