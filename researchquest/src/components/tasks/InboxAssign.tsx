import type { Task } from "../../types/database";
import { CATEGORIES } from "./taskTypes";
import type { TaskCategory } from "./taskTypes";

interface InboxAssignProps {
  task: Task;
  onAssign: (task: Task, category: TaskCategory) => void;
}

/** Quick triage for an uncategorized task; leaving it untouched keeps it in Inbox. */
export function InboxAssign({ task, onAssign }: InboxAssignProps) {
  return (
    <select
      value=""
      onChange={(event) => {
        if (event.target.value) onAssign(task, event.target.value as TaskCategory);
      }}
      aria-label={`Assign category for ${task.title}`}
      className="min-h-11 rounded-control border border-border-moderate bg-bg-base px-2 py-1 text-small text-text-secondary focus:outline-hidden focus:ring-2 focus:ring-focus md:min-h-0"
    >
      <option value="">Assign category…</option>
      {CATEGORIES.map((category) => (
        <option key={category} value={category}>
          {category}
        </option>
      ))}
    </select>
  );
}
