import { toast } from "sonner";
import { useHasOlder } from "../../store/libraryPagingStore";
import { CollectionExportMenu } from "../ui/CollectionExportMenu";
import {
  convertTasksToCSV,
  convertTasksToJSON,
  convertTasksToMarkdown,
  downloadFile,
} from "../../utils/export";
import { tasksToCalendar } from "../../utils/taskCalendar";
import { logger } from "../../utils/logger";
import { todayKey } from "../../utils/time";
import type { Task } from "../../types/database";

const FORMATS = {
  markdown: { extension: "md", type: "text/markdown", convert: convertTasksToMarkdown },
  csv: { extension: "csv", type: "text/csv", convert: convertTasksToCSV },
  json: { extension: "json", type: "application/json", convert: convertTasksToJSON },
} as const;

/** `shown` is the filtered list; `all` is every loaded task, in the same order. */
export function TaskExportMenu({ shown, all }: { shown: Task[]; all: Task[] }) {
  const partial = useHasOlder("tasks");
  // Scope 0 is the shown tasks, preselected on every opening.
  const save = (scope: number, extension: string, type: string, build: (tasks: Task[]) => [string, string] | null) => {
    const name = scope ? "all" : "shown";
    const tasks = scope ? all : shown;
    if (tasks.length === 0) {
      toast.error("No tasks to export");
      return;
    }
    try {
      const file = build(tasks);
      if (!file) return;
      downloadFile(file[0], `research-tasks-${name}-${todayKey()}.${extension}`, type);
      toast.success(file[1]);
    } catch (err) {
      logger.error("Export failed", err);
      toast.error("Failed to export tasks");
    }
  };

  return (
    <CollectionExportMenu
      scopes={[`Shown tasks (${shown.length})`, `${partial ? "All loaded tasks" : "All tasks"} (${all.length})`]}
      onExport={(format, scope) => {
        const { extension, type, convert } = FORMATS[format];
        save(scope, extension, type, (tasks) => [
          convert(tasks),
          `Exported ${tasks.length} ${scope ? `tasks (${partial ? "all loaded" : "all"})` : "shown tasks"} as ${format.toUpperCase()}`,
        ]);
      }}
      onCalendar={(scope) => save(scope, "ics", "text/calendar", (tasks) => {
        const { content, events, undated } = tasksToCalendar(tasks);
        const omitted = `${undated} undated ${undated === 1 ? "task" : "tasks"} left out`;
        if (events === 0) {
          toast.error(`No dated tasks to export: ${omitted}`);
          return null;
        }
        return [content, `Exported ${events} calendar ${events === 1 ? "event" : "events"}${undated ? `; ${omitted}` : ""}`];
      })}
    />
  );
}
