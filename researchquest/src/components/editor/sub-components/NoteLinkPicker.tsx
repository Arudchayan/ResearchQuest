import { useState } from "react";
import { useAppStore } from "../../../store/appStore";
import { displayNoteTitle } from "../../../utils/text";

interface NoteLinkPickerProps {
  readonly excludeId: string;
  readonly url: string;
  readonly onPick: (url: string, title: string) => void;
}

const MAX_MATCHES = 6;

/** Finds a local note to link by its stable /notes/:id route, so renaming it breaks nothing. */
export function NoteLinkPicker({ excludeId, url, onPick }: NoteLinkPickerProps) {
  const notes = useAppStore((state) => state.notes);
  const [query, setQuery] = useState("");
  const term = query.trim().toLowerCase();
  const matches = term
    ? notes.filter((note) => note.id !== excludeId && `${displayNoteTitle(note)}\n${note.markdown_body}`.toLowerCase().includes(term)).slice(0, MAX_MATCHES)
    : [];
  const picked = notes.find((note) => url === `/notes/${note.id}`);
  const pick = (id: string, title: string, form: HTMLFormElement | null) => {
    onPick(`/notes/${id}`, title);
    setQuery("");
    form?.querySelector<HTMLElement>('[type="submit"]')?.focus();
  };

  return (
    <div>
      <label htmlFor="link-note" className="mb-1.5 block text-caption font-semibold text-text-secondary">Find a note</label>
      <input
        id="link-note"
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          const first = matches[0];
          if (first) pick(first.id, displayNoteTitle(first), event.currentTarget.form);
        }}
        className="w-full rounded-lg border border-border-moderate bg-bg-surface px-3 py-2.5 text-small text-text-primary shadow-sm focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus"
      />
      {term && (
        <ul aria-label="Matching notes" className="mt-1">
          {matches.map((note) => (
            <li key={note.id}>
              <button
                type="button"
                onClick={(event) => pick(note.id, displayNoteTitle(note), event.currentTarget.form)}
                className="block min-h-11 w-full rounded-control px-2 py-1 text-left hover:bg-bg-elevated focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus"
              >
                <span className="block truncate text-small text-text-primary">{displayNoteTitle(note)}</span>
                <span className="block truncate text-caption text-text-tertiary">{note.markdown_body.slice(0, 120)}</span>
              </button>
            </li>
          ))}
          {matches.length === 0 && <li className="text-caption text-text-tertiary">No matching notes</li>}
        </ul>
      )}
      {picked && (
        <p role="status" className="mt-1 text-caption text-text-secondary">
          Links to “{displayNoteTitle(picked)}”. Renaming it keeps the link; your link text stays as written.
        </p>
      )}
    </div>
  );
}
