import { useMemo, useRef, useState } from "react";
import type { Task } from "../../types/database";
import { formatDateLabel } from "../../utils/time";
import { Button } from "../ui/button";
import { reviewCandidates } from "./todayReviewCandidates";

interface Props {
  ownerId: string;
  day: string;
  tasks: Task[];
  planned: Task[];
  onApply: (ownerId: string, day: string, ids: readonly string[]) => number | null;
}

export function TodayPlanningReview({ ownerId, day, tasks, planned, onApply }: Props) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [limit, setLimit] = useState(30);
  const [message, setMessage] = useState("");
  const opener = useRef<HTMLButtonElement>(null);
  const candidates = useMemo(() => open
    ? reviewCandidates(tasks, ownerId, day, new Set(planned.map((task) => task.id)))
    : [], [open, tasks, ownerId, day, planned]);
  const eligible = new Set(candidates.map(({ task }) => task.id));
  const count = selected.filter((id) => eligible.has(id)).length;
  const close = () => {
    setOpen(false);
    setSelected([]);
    opener.current?.focus();
  };
  const apply = () => {
    // Preserve explicit selection order and re-check each task in the store.
    const added = onApply(ownerId, day, selected.filter((id) => eligible.has(id)));
    if (added === null) {
      setMessage("The active account or day changed. Reopen the review.");
      close();
      return;
    }
    setMessage(added ? `Added ${added} ${added === 1 ? "task" : "tasks"} to Today.` : "No additional tasks are available.");
    close();
  };

  return (
    <div className="mb-3 border-b border-border-subtle pb-3">
      <button
        ref={opener}
        type="button"
        aria-expanded={open}
        aria-controls={open ? "today-planning-review" : undefined}
        className="min-h-11 text-small font-medium text-primary-500 underline focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus"
        onClick={() => {
          if (open) { close(); return; }
          setSelected([]); setLimit(30); setMessage(""); setOpen(true);
        }}
      >
        Review today’s plan
      </button>
      <p className="text-caption text-text-secondary" aria-live="polite">{message}</p>
      {open && (
        <section id="today-planning-review" aria-label="Planning review" className="space-y-2 rounded-control border border-border-subtle p-3">
          <p className="text-small text-text-secondary">
            {planned.filter((task) => task.user_id === ownerId).length} already on Today. Choose extra work to pin without changing due dates or task status.
          </p>
          {candidates.length ? (
            <ul className="max-h-80 space-y-1 overflow-auto">
              {candidates.slice(0, limit).map(({ task, due, reason }) => (
                <li key={task.id}>
                  <label className="flex min-h-11 cursor-pointer items-start gap-2 rounded-sm p-2 hover:bg-bg-elevated">
                    <input
                      type="checkbox"
                      aria-label={`Review task: ${task.title}`}
                      checked={selected.includes(task.id)}
                      onChange={(event) => {
                        const checked = event.target.checked;
                        setSelected((current) => checked
                          ? [...current, task.id] : current.filter((id) => id !== task.id));
                      }}
                      className="mt-1 h-4 w-4 shrink-0 accent-(--primary-500)"
                    />
                    <span className="min-w-0 break-words text-small">
                      {task.title}
                      <span className="block text-caption text-text-secondary">
                        {reason}{due ? ` · ${formatDateLabel(due)}` : ""} · {task.priority} priority
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          ) : <p className="text-small text-text-secondary">No additional open tasks in the loaded list.</p>}
          {candidates.length > limit && (
            <Button type="button" size="sm" variant="outline" onClick={() => setLimit((value) => value + 30)}>Show more tasks</Button>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" onClick={apply} disabled={count === 0}>Add {count} to Today</Button>
            <Button type="button" variant="ghost" onClick={close}>Skip review</Button>
          </div>
        </section>
      )}
    </div>
  );
}
