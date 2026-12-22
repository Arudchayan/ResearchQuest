import { useId, useState } from "react";
import type { TopicWithCounts } from "../../types/database";

const SHOWN = 50;

interface Props {
  topics: TopicWithCounts[];
  describe: (topic: TopicWithCounts) => string;
  busy: boolean;
  onPick: (topic: TopicWithCounts) => void;
}

/** Type-to-filter topic list. The picked option is identified by id, never by name. */
export function TopicPicker({ topics, describe, busy, onPick }: Props) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = open
    ? topics.filter((topic) => terms.every((term) => topic.name.toLowerCase().includes(term)))
    : [];
  const shown = matches.slice(0, SHOWN);
  const current = shown[Math.min(active, shown.length - 1)];

  const pick = (topic: TopicWithCounts) => {
    if (busy) return;
    setQuery("");
    setOpen(false);
    onPick(topic);
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (step) {
      event.preventDefault();
      const next = open ? Math.max(0, Math.min(shown.length - 1, active + step)) : 0;
      setOpen(true);
      setActive(next);
      document.getElementById(`${id}-${shown[next]?.id}`)?.scrollIntoView?.({ block: "nearest" });
    } else if (event.key === "Enter" && open && current) {
      event.preventDefault();
      pick(current);
    } else if (event.key === "Escape" && open) {
      // Close only the list, not a surrounding dialog.
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    }
  };

  return (
    <div>
      <label htmlFor={id} className="block text-caption text-text-secondary mb-1">
        Add an existing topic
      </label>
      <input
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={open && current ? `${id}-${current.id}` : undefined}
        aria-disabled={busy}
        autoComplete="off"
        placeholder="Search topics by name…"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
          setActive(0);
        }}
        onClick={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        className="w-full rounded-control border border-border-subtle bg-bg-base px-3 py-2 text-small text-text-primary focus:outline-hidden focus:ring-2 focus:ring-focus"
      />
      <ul
        id={`${id}-list`}
        role="listbox"
        aria-label="Matching topics"
        hidden={!open}
        className="mt-1 max-h-60 overflow-y-auto rounded-control border border-border-subtle bg-bg-base"
      >
        {shown.map((topic) => (
          <li
            key={topic.id}
            id={`${id}-${topic.id}`}
            role="option"
            aria-selected={topic === current}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => pick(topic)}
            className={`cursor-pointer px-3 py-2 text-small text-text-primary ${topic === current ? "bg-bg-elevated" : ""}`}
          >
            {topic.name}
            <span className="block truncate text-caption text-text-secondary">{describe(topic)}</span>
          </li>
        ))}
      </ul>
      {open && matches.length !== shown.length && (
        <p className="text-caption text-text-secondary">
          Showing {SHOWN} of {matches.length}. Keep typing to narrow.
        </p>
      )}
      {open && matches.length === 0 && (
        <p className="text-caption text-text-secondary" role="status">No topics match.</p>
      )}
    </div>
  );
}
