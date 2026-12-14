import { useId, useRef } from "react";
import type { TaskSubtask } from "../../types/database";
import { MAX_SUBTASKS, MAX_SUBTASK_TITLE } from "../../utils/taskSubtasks";
import { Button } from "../ui/button";
import { Input } from "../ui/input";

interface Props {
  value: TaskSubtask[];
  onChange: (value: TaskSubtask[]) => void;
  disabled: boolean;
}

export function SubtaskEditor({ value, onChange, disabled }: Props) {
  const id = useId();
  const pendingFocus = useRef<string | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const move = (index: number, delta: number) => {
    const next = [...value];
    [next[index], next[index + delta]] = [next[index + delta], next[index]];
    onChange(next);
    // The move control may now be disabled at the boundary.
    document.getElementById(id + next[index + delta].id)?.focus();
  };
  return (
    <fieldset disabled={disabled} className="space-y-2">
      <legend className="font-medium">Subtasks</legend>
      <p className="text-small text-text-secondary">
        Subtasks and the parent task are completed independently.
      </p>
      <ol className="space-y-3">
        {value.map((item, index) => (
          <li key={item.id} className="space-y-1">
            <div className="flex items-center gap-2">
              <input type="checkbox" aria-label={`Complete subtask ${item.title || index + 1}`}
                checked={item.done}
                onChange={event => onChange(value.map(row => row.id === item.id
                  ? { ...row, done: event.target.checked } : row))} />
              <Input id={id + item.id} aria-label={`Subtask ${index + 1} title`} required
                maxLength={MAX_SUBTASK_TITLE} value={item.title}
                ref={node => {
                  if (node && pendingFocus.current === item.id) {
                    pendingFocus.current = null;
                    node.focus();
                  }
                }}
                onChange={event => onChange(value.map(row => row.id === item.id
                  ? { ...row, title: event.target.value } : row))} />
            </div>
            <div className="flex flex-wrap gap-1">
              <Button type="button" variant="ghost" size="sm" disabled={index === 0}
                aria-label={`Move up: subtask ${index + 1}`} onClick={() => move(index, -1)}>Move up</Button>
              <Button type="button" variant="ghost" size="sm" disabled={index === value.length - 1}
                aria-label={`Move down: subtask ${index + 1}`} onClick={() => move(index, 1)}>Move down</Button>
              <Button type="button" variant="ghost" size="sm" aria-label={`Delete subtask ${index + 1}`}
                onClick={() => {
                  const neighbor = value[index + 1] || value[index - 1];
                  if (neighbor) document.getElementById(id + neighbor.id)?.focus();
                  else addButton.current?.focus();
                  onChange(value.filter(row => row.id !== item.id));
                }}>Delete</Button>
            </div>
          </li>
        ))}
      </ol>
      <Button type="button" variant="outline" size="sm" ref={addButton}
        disabled={value.length >= MAX_SUBTASKS}
        onClick={() => {
          const item = { id: crypto.randomUUID(), title: "", done: false };
          pendingFocus.current = item.id;
          onChange([...value, item]);
        }}>Add subtask</Button>
    </fieldset>
  );
}
