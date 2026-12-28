import { useId, useState } from "react";

import { Input } from "../ui/input";
import { Label } from "../ui/label";

export interface PickerOption {
  id: string;
  title: string;
  /** What tells it from others of the same title: "Yao 2022". */
  detail?: string | undefined;
  /** What the search looks through, when it is more than the title. */
  text?: string | undefined;
}

interface RecordPickerProps {
  label: string;
  placeholder: string;
  /** In the order to offer them while nothing is typed. */
  options: readonly PickerOption[];
  onPick: (id: string) => void;
  /** Offers to make one that does not exist yet, from what was typed. */
  create?: { label: string; onCreate: (title: string) => void } | undefined;
  autoFocus?: boolean | undefined;
}

/** Few enough to take in at a glance, in a dialog on a phone. */
const SHOWN = 6;

/**
 * One record out of many: the likeliest are there at once, and typing finds
 * the rest. Arrows move and Enter picks while the focus stays in the field.
 */
export function RecordPicker({ label, placeholder, options, onPick, create, autoFocus }: RecordPickerProps) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = options.filter(({ title, text = title }) => {
    const searched = text.toLowerCase();
    return words.every((word) => searched.includes(word));
  });
  const shown = matches.slice(0, SHOWN);
  const items = [
    ...shown.map((option) => ({ key: option.id, title: option.title, detail: option.detail, pick: () => onPick(option.id) })),
    ...(create ? [{ key: "new", title: query.trim() ? `${create.label}: “${query.trim()}”` : create.label, detail: undefined, pick: () => create.onCreate(query.trim()) }] : []),
  ];
  const current = items[Math.min(active, items.length - 1)];

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        role="combobox"
        aria-expanded={items.length > 0}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={current ? `${id}-${current.key}` : undefined}
        aria-describedby={`${id}-count`}
        autoComplete="off"
        autoFocus={autoFocus}
        placeholder={placeholder}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
        }}
        onKeyDown={(event) => {
          const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
          if (step) {
            event.preventDefault();
            const next = Math.max(0, Math.min(items.length - 1, active + step));
            setActive(next);
            // The focus stays in the field, so nothing else brings the option into view.
            document.getElementById(`${id}-${items[next]?.key}`)?.scrollIntoView?.({ block: "nearest" });
          } else if (event.key === "Enter") {
            // Enter chooses here; it never submits the form around the field.
            event.preventDefault();
            current?.pick();
          }
        }}
      />
      <ul id={`${id}-list`} role="listbox" aria-label={label} className="rounded-control border border-border-subtle">
        {items.map((item) => (
          <li
            key={item.key}
            id={`${id}-${item.key}`}
            role="option"
            aria-selected={item === current}
            // The field keeps the focus, so that typing goes on narrowing the list.
            onMouseDown={(event) => event.preventDefault()}
            onClick={item.pick}
            className="control-size flex cursor-pointer flex-wrap items-center gap-x-2 px-3 py-1.5 text-small not-last:border-b not-last:border-border-subtle hover:bg-bg-elevated aria-selected:current-fill"
          >
            <span className="line-clamp-3 min-w-0 flex-[1_1_10rem] wrap-break-word">{item.title}</span>
            {item.detail && <span className="max-w-32 truncate text-caption text-text-secondary">{item.detail}</span>}
          </li>
        ))}
      </ul>
      <p id={`${id}-count`} role="status" className="text-caption text-text-secondary">
        {matches.length === 0
          ? words.length > 0 ? "Nothing matches." : ""
          : matches.length > SHOWN && `${SHOWN} of ${matches.length.toLocaleString()}. Type to find others.`}
      </p>
    </div>
  );
}
