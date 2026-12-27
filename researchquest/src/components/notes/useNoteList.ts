import { useCallback, useEffect, useMemo, useState } from "react";

import { useFilteredList } from "../../hooks/useFilteredList";
import { compareNewestLibraryRows } from "../../lib/libraryContinuation";
import type { Note } from "../../types/database";
import { isArchivedNote } from "../../utils/noteArchive";
import { displayNoteTitle } from "../../utils/text";
import type { ActiveFilter } from "../ui/Toolbar";

export const NOTE_SORTS = [
  { value: "updated_desc", label: "Last edited" },
  { value: "updated_asc", label: "Edited longest ago" },
  { value: "created_desc", label: "Newest" },
  { value: "created_asc", label: "Oldest" },
  { value: "title_asc", label: "Title A to Z" },
  { value: "title_desc", label: "Title Z to A" },
] as const;
type NoteSort = (typeof NOTE_SORTS)[number]["value"];

export interface NoteFilters {
  show: "active" | "archived";
  tag: string;
}
const NO_FILTERS: NoteFilters = { show: "active", tag: "" };

const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });
const byTitle = (a: Note, b: Note) => collator.compare(displayNoteTitle(a), displayNoteTitle(b)) || a.id.localeCompare(b.id);

const COMPARE: Record<NoteSort, (a: Note, b: Note) => number> = {
  updated_desc: compareNewestLibraryRows,
  updated_asc: (a, b) => a.updated_at.localeCompare(b.updated_at),
  created_desc: (a, b) => b.created_at.localeCompare(a.created_at),
  created_asc: (a, b) => a.created_at.localeCompare(b.created_at),
  title_asc: byTitle,
  title_desc: (a, b) => byTitle(b, a),
};

const searchText = (note: Note) => `${note.title || ""} ${note.markdown_body || ""}`;

/** The notes list's search, filters and order, and the notes they leave. */
export function useNoteList(notes: Note[], selected: Note | null) {
  const [searchInput, setSearchInput] = useState("");
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState(NO_FILTERS);
  const [sort, setSort] = useState<NoteSort>("updated_desc");
  const { show, tag } = filters;

  // Filtering waits for a pause in typing.
  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(searchInput), 150);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // Opening an archived note by link, or archiving the open one, shows it where it now lives.
  const openArchived = selected ? isArchivedNote(selected) : false;
  useEffect(() => {
    if (openArchived) setFilters((current) => (current.show === "archived" ? current : { show: "archived", tag: "" }));
  }, [openArchived, selected?.id]);

  const viewNotes = useMemo(() => notes.filter((note) => isArchivedNote(note) === (show === "archived")), [notes, show]);
  const archivedCount = useMemo(() => notes.filter(isArchivedNote).length, [notes]);
  const tags = useMemo(() => [...new Set(viewNotes.flatMap((note) => note.tags ?? []))].sort(), [viewNotes]);
  const matches = useCallback((note: Note) => !tag || Boolean(note.tags?.includes(tag)), [tag]);
  const shown = useFilteredList(viewNotes, query, searchText, COMPARE[sort], matches);

  const active = useMemo(() => {
    const tokens: ActiveFilter[] = [];
    const add = (id: keyof NoteFilters, label: string) =>
      tokens.push({ id, label, onRemove: () => setFilters((current) => ({ ...current, [id]: NO_FILTERS[id] })) });
    if (show === "archived") add("show", "Archived");
    if (tag) add("tag", `#${tag}`);
    return tokens;
  }, [show, tag]);

  return {
    searchInput,
    setSearchInput,
    query: query.trim(),
    filters,
    setFilters,
    clearFilters: () => setFilters(NO_FILTERS),
    active,
    sort,
    setSort: (value: string) => setSort(value as NoteSort),
    tags,
    shown,
    archivedCount,
  };
}

export type NoteList = ReturnType<typeof useNoteList>;
