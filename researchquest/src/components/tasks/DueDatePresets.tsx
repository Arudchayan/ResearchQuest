import { Button } from "../ui/button";
import { dayFromToday, nextWorkday } from "./taskDates";

export function DueDatePresets({ value, onChange }: { value: string; onChange: (dueDate: string) => void }) {
  const presets = [
    ["Today", dayFromToday(0)],
    ["Tomorrow", dayFromToday(1)],
    ["Next workday", nextWorkday()],
    ["No due date", ""],
  ] as const;
  return (
    <div role="group" aria-label="Due date shortcuts" className="mt-2 flex flex-wrap gap-2">
      {presets.map(([label, day]) => (
        <Button
          key={label}
          type="button"
          size="sm"
          variant={value === day ? "secondary" : "outline"}
          aria-pressed={value === day}
          onClick={() => onChange(day)}
          className="text-small"
        >
          {label}
        </Button>
      ))}
    </div>
  );
}
