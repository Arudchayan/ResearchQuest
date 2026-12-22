import { AlertCircle, Clock } from "lucide-react";
import { Badge } from "../ui/Badge";
import { todayKey } from "../../utils/time";
import { deadlineOf } from "./taskDates";

const RELATIVE = { past: "Overdue", today: "Due today", tomorrow: "Due tomorrow", later: null, none: null };

/** Relative wording for near deadlines, always beside the exact day. A finished task shows only the day. */
export function TaskDueDate({ dueDate, completed }: { dueDate: Date; completed: boolean }) {
  const day = todayKey(dueDate);
  const deadline = completed ? "none" : deadlineOf(day);
  const relative = RELATIVE[deadline];
  const exact = <time dateTime={day}>{dueDate.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</time>;

  if (deadline === "past") {
    return (
      <Badge variant="priority-overdue" className="font-medium text-small">
        <AlertCircle className="h-3 w-3" aria-hidden="true" />
        {exact}
        <span>({relative})</span>
      </Badge>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-caption text-text-tertiary">
      <Clock className="h-3 w-3" aria-hidden="true" />
      {exact}
      {relative && <span className="font-medium text-text-secondary">({relative})</span>}
    </span>
  );
}
