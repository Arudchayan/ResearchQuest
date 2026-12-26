import { compareNewestLibraryRows } from "../../lib/libraryContinuation";
import { LibraryLoadOlder } from "../ui/LibraryLoadOlder";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Ref } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  Archive,
  ArrowUpDown,
  FileText,
  Loader2,
  Plus,
  Search,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useFilteredList } from "../../hooks/useFilteredList";
import { displayNoteTitle } from "../../utils/text";
import { logger } from "../../utils/logger";
import {
  convertNotesToCSV,
  convertNotesToJSON,
  convertNotesToMarkdown,
  downloadFile,
} from "../../utils/export";
import { SyncErrorNotice } from "../layout/SyncErrorNotice";
import { CollectionExportMenu } from "../ui/CollectionExportMenu";
import { ResumeDraftBanner } from "./ResumeDraftBanner";
import { ListSkeleton } from "../ui/Skeleton";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import type { Note } from "../../types/database";
import type { DataSyncError } from "../../store/shellStore";
import { NewNoteMenu } from "./NewNoteMenu";
import type { NoteTemplate } from "../../utils/noteTemplates";
import { NoteCard } from "./NoteCard";
import { useNotesListView } from "./useNotesListView";

type SortOption =
  | "updated_desc"
  | "updated_asc"
  | "created_desc"
  | "created_asc"
  | "title_asc"
  | "title_desc";

interface NotesSidebarProps {
  readonly notes: Note[];
  readonly selectedNote: Note | null;
  readonly notesLoading: boolean;
  readonly notesSyncError: DataSyncError | null;
  readonly isCreating: boolean;
  readonly isMobileEditorOpen: boolean;
  readonly listRef: Ref<HTMLElement>;
  /** Ask the list to scroll a logical row into view and focus it (e.g. after mobile Back). */
  readonly focusRequest?: NoteFocusRequest | null;
  readonly onCreateNote: () => void;
  readonly onPrepareDigest?: (ids: readonly string[]) => void;
  readonly onSelectNote: (note: Note, keyboardActivation: boolean) => void;
  readonly onDeleteNote: (noteId: string) => void;
  readonly onArchiveNote: (noteId: string) => void;
  readonly onUnarchiveNote: (noteId: string) => void;
  readonly onDuplicateNote: (noteId: string) => void;
  readonly onStartTemplate: (template: NoteTemplate) => void;
  readonly onImportMarkdown: (file: File) => void;
  /** Set while an unsaved draft is waiting; shown here when the editor pane is not. */
  readonly onResumeDraft?: (() => void) | null;
}


export interface NoteFocusRequest {
  /** Null when no note was resolved (unavailable permalink): focus falls back to search. */
  readonly noteId: string | null;
  readonly nonce: number;
}

const FOCUS_RETRY_FRAMES = 12;

const countNotes = (count: number) => `${count} ${count === 1 ? "note" : "notes"}`;

const titleCollator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

/** Orders by the title shown on the card, falling back to a stable id order for ties. */
function compareNoteTitles(a: Note, b: Note, direction: 1 | -1): number {
  const byTitle = titleCollator.compare(displayNoteTitle(a), displayNoteTitle(b)) * direction;
  return byTitle || a.id.localeCompare(b.id);
}

function compareNotes(sortOption: SortOption, a: Note, b: Note): number {

  switch (sortOption) {
    case "updated_desc": return compareNewestLibraryRows(a, b);
    case "updated_asc": return a.updated_at.localeCompare(b.updated_at);
    case "created_desc": return b.created_at.localeCompare(a.created_at);
    case "created_asc": return a.created_at.localeCompare(b.created_at);
    case "title_asc": return compareNoteTitles(a, b, 1);
    case "title_desc": return compareNoteTitles(a, b, -1);
    default: return 0;
  }
}

export function NotesSidebar({
  notes,
  selectedNote,
  notesLoading,
  notesSyncError,
  isCreating,
  isMobileEditorOpen,
  listRef,
  focusRequest = null,
  onCreateNote,
  onPrepareDigest,
  onSelectNote,
  onDeleteNote,
  onArchiveNote,
  onUnarchiveNote,
  onDuplicateNote,
  onStartTemplate, onImportMarkdown, onResumeDraft,
}: NotesSidebarProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [sortOption, setSortOption] = useState<SortOption>("updated_desc");
  const searchInputRef = useRef<HTMLInputElement>(null);
  // Kept by id across search, tag and list-view changes; the list below the filters names every one.
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(() => new Set<string>());
  const toggleSelected = useCallback((id: string) => setSelectedIds((current) => {
    const next = new Set(current);
    if (!next.delete(id)) next.add(id);
    return next;
  }), []);
  const selectedNotes = useMemo(() => notes.filter((note) => selectedIds.has(note.id)), [notes, selectedIds]);
  const parentRef = useRef<HTMLDivElement>(null);

  const clearTag = useCallback(() => setSelectedTag(null), []);
  const { listView, setListView, archivedCount, viewNotes } = useNotesListView(notes, selectedNote, clearTag);
  const allTags = useMemo(() => Array.from(new Set(viewNotes.flatMap((note) => note.tags || []))).sort(), [viewNotes]);
  const searchableFields = useCallback((note: Note) => [note.title || "", note.markdown_body || ""].join(" "), []);
  const sortNotes = useCallback((a: Note, b: Note) => compareNotes(sortOption, a, b), [sortOption]);
  const filterByTag = useCallback(
    (note: Note) => !selectedTag || note.tags?.includes(selectedTag) === true,
    [selectedTag],
  );
  const filteredNotes = useFilteredList(viewNotes, searchQuery, searchableFields, sortNotes, filterByTag);
  const rowVirtualizer = useVirtualizer({
    count: filteredNotes.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 152,
    overscan: 5,
  });

  useEffect(() => {
    if (!isMobileEditorOpen) {
      requestAnimationFrame(() => {
        if (typeof rowVirtualizer.measure === "function") {
          rowVirtualizer.measure();
        }
      });
    }
  }, [isMobileEditorOpen, rowVirtualizer]);

  const [positionAnnouncement, setPositionAnnouncement] = useState("");
  const frameRef = useRef(0);
  // Target of an in-flight focus move, so key repeats before it lands continue from it.
  const pendingIndexRef = useRef<number | null>(null);
  useEffect(() => () => cancelAnimationFrame(frameRef.current), []);

  // Scroll the logical row into view, then focus it once the virtualizer has
  // mounted it. Bounded so a row that never mounts cannot loop forever.
  const focusNoteRow = useCallback((index: number, onMissing?: () => void) => {
    const target = filteredNotes[index];
    if (!target) { pendingIndexRef.current = null; onMissing?.(); return; }
    pendingIndexRef.current = index;
    if (typeof rowVirtualizer.scrollToIndex === "function") rowVirtualizer.scrollToIndex(index, { align: "auto" });
    cancelAnimationFrame(frameRef.current);
    let frames = 0;
    const attempt = () => {
      const button = Array.from(parentRef.current?.querySelectorAll<HTMLElement>("[data-note-card]") ?? [])
        .find((element) => element.dataset["noteCard"] === target.id);
      if (button) {
        button.focus();
        pendingIndexRef.current = null;
        setPositionAnnouncement(`Note ${index + 1} of ${filteredNotes.length}: ${displayNoteTitle(target)}`);
        return;
      }
      if (++frames >= FOCUS_RETRY_FRAMES) { pendingIndexRef.current = null; onMissing?.(); return; }
      frameRef.current = requestAnimationFrame(attempt);
    };
    frameRef.current = requestAnimationFrame(attempt);
  }, [filteredNotes, rowVirtualizer]);

  const lastFocusNonce = useRef<number | null>(null);
  useEffect(() => {
    if (!focusRequest || lastFocusNonce.current === focusRequest.nonce) return;
    lastFocusNonce.current = focusRequest.nonce;
    const fallback = () => searchInputRef.current?.focus();
    focusNoteRow(filteredNotes.findIndex((note) => note.id === focusRequest.noteId), fallback);
  }, [focusRequest, filteredNotes, focusNoteRow]);

  const handleListKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    const card = (event.target as HTMLElement).closest<HTMLElement>("[data-note-card]");
    if (!card) return;
    const focusedIndex = filteredNotes.findIndex((note) => note.id === card.dataset["noteCard"]);
    const current = pendingIndexRef.current ?? focusedIndex;
    if (current < 0) return;
    const last = filteredNotes.length - 1;
    const next = event.key === "ArrowDown" ? Math.min(current + 1, last)
      : event.key === "ArrowUp" ? Math.max(current - 1, 0)
      : event.key === "Home" ? 0
      : event.key === "End" ? last
      : null;
    if (next === null) return;
    event.preventDefault();
    if (next !== current || pendingIndexRef.current !== null) focusNoteRow(next);
  };

  const handleExport = (format: "markdown" | "csv" | "json", scope: number) => {
    const exported = scope === 1 ? selectedNotes : filteredNotes;
    if (exported.length === 0) {
      toast.error("No notes to export");
      return;
    }

    const timestamp = new Date().toISOString().split("T")[0];
    try {
      const [convert, extension, type] = ({
        markdown: [convertNotesToMarkdown, "md", "text/markdown"],
        csv: [convertNotesToCSV, "csv", "text/csv"],
        json: [convertNotesToJSON, "json", "application/json"],
      } as const)[format];
      downloadFile(convert(exported), `research-notes-${timestamp}.${extension}`, type);
      toast.success(`Exported ${countNotes(exported.length)} as ${format.toUpperCase()}`);
    } catch (error) {
      logger.error("Export failed", error);
      toast.error("Failed to export notes");
    }
  };

  return (
    <aside ref={listRef} data-notes-list className={`min-h-0 min-w-0 w-full h-full shrink-0 flex-col border-b border-border-subtle bg-bg-surface lg:flex lg:h-full lg:max-h-none lg:w-80 lg:flex-none lg:border-b-0 lg:border-r ${isMobileEditorOpen ? "hidden" : "flex"}`} aria-label="Notes list">
      <div className="space-y-4 border-b border-border-subtle p-4">
        <div className="flex items-center justify-between">
          <p aria-hidden="true" className="font-serif text-subtitle font-bold text-text-primary">Notes</p>
          <h2 className="sr-only">Notes list</h2>
          <div className="flex items-center gap-2">
            <CollectionExportMenu iconLabel="Export notes"
              {...(selectedNotes.length > 0 ? { scopes: [`Current results: ${countNotes(filteredNotes.length)}`, `Selected: ${countNotes(selectedNotes.length)}`] } : {})}
              onExport={handleExport}
            />
            <NewNoteMenu disabled={isCreating} onTemplate={onStartTemplate} onImport={onImportMarkdown} />
            <Button type="button" size="icon" onClick={onCreateNote} disabled={isCreating} aria-label={isCreating ? "Creating note" : "Create new note"}>
              {isCreating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            </Button>
          </div>
        </div>

        <div className="space-y-2">
          <div className="relative">
            <label htmlFor="notes-search-input" className="sr-only">Search notes</label>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-tertiary" />
            <Input id="notes-search-input" ref={searchInputRef} type="search" placeholder="Search notes..." value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} className="bg-bg-base pl-10 pr-12 text-small" />
            {searchQuery && <Button type="button" variant="ghost" size="icon" onClick={() => { setSearchQuery(""); searchInputRef.current?.focus(); }} className="absolute right-0 top-1/2 -translate-y-1/2 rounded-full text-text-tertiary hover:text-text-primary" aria-label="Clear search"><X className="h-3.5 w-3.5" aria-hidden="true" /></Button>}
          </div>
          <div className="flex items-center gap-2">
            <ArrowUpDown className="h-4 w-4 shrink-0 text-text-tertiary" aria-hidden="true" />
            <select value={sortOption} onChange={(event) => setSortOption(event.target.value as SortOption)} className="min-h-11 min-w-0 w-full rounded-control border border-border-moderate bg-bg-base px-3 py-2 text-small text-text-primary shadow-sm focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2 md:min-h-0" aria-label="Sort notes">
              <option value="updated_desc">Last updated (newest)</option><option value="updated_asc">Last updated (oldest)</option><option value="created_desc">Date created (newest)</option><option value="created_asc">Date created (oldest)</option><option value="title_asc">Title (A–Z)</option><option value="title_desc">Title (Z–A)</option>
            </select>
          </div>
          <div role="group" aria-label="Notes list view" className="flex gap-2">
            <ListViewButton active={listView === "active"} onClick={() => setListView("active")}>Active</ListViewButton>
            <ListViewButton active={listView === "archived"} onClick={() => setListView("archived")}>Archived ({archivedCount})</ListViewButton>
          </div>
          {allTags.length > 0 && <div className="flex flex-wrap gap-2 overflow-x-auto pb-1">{allTags.map((tag) => <button key={tag} type="button" onClick={() => setSelectedTag((current) => current === tag ? null : tag)} className={`min-h-11 min-w-11 shrink-0 rounded-control border px-2 py-1 text-caption font-medium transition-colors focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus md:min-h-0 ${selectedTag === tag ? "border-primary-500 bg-primary-50 text-text-primary" : "border-border-subtle bg-bg-elevated text-text-secondary hover:border-border-moderate hover:text-text-primary"}`} aria-label={`Filter notes by tag ${tag}`} aria-pressed={selectedTag === tag}>#{tag}</button>)}</div>}
          {selectedNotes.length > 0 && <SelectedNotes notes={selectedNotes} onToggle={toggleSelected}
            onClear={() => { setSelectedIds(new Set()); searchInputRef.current?.focus(); }}
            onPrepareDigest={onPrepareDigest} digestDisabled={isCreating || selectedNotes.length !== selectedIds.size} />}
        </div>
      </div>

      <SyncErrorNotice error={notesSyncError} resource="notes" className="mx-4 mt-4 shrink-0" />
      {onResumeDraft && <ResumeDraftBanner onResume={onResumeDraft} className="shrink-0 lg:hidden" />}
      <div ref={parentRef} className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto">
        {notesLoading && notes.length === 0 ? (
          <div className="p-4"><ListSkeleton count={6} itemType="note" /></div>
        ) : filteredNotes.length === 0 ? !notesSyncError && (listView === "archived" ? (
          <ArchivedEmptyState searchQuery={searchQuery} onShowActive={() => setListView("active")} />
        ) : (
          <NotesEmptyState searchQuery={searchQuery} selectedTag={selectedTag} isCreating={isCreating} onCreateNote={onCreateNote} onClearTag={() => setSelectedTag(null)} />
        )) : (
          <div role="list" aria-label="Note results" aria-describedby="notes-list-keys" onKeyDown={handleListKeyDown} style={{ height: `${rowVirtualizer.getTotalSize()}px`, position: "relative" }}>
            {rowVirtualizer.getVirtualItems().map((virtualRow) => {
              const note = filteredNotes[virtualRow.index];
              return note ? <div key={note.id} role="listitem" aria-posinset={virtualRow.index + 1} aria-setsize={filteredNotes.length} ref={rowVirtualizer.measureElement} data-index={virtualRow.index} style={{ position: "absolute", top: 0, left: 0, width: "100%", transform: `translateY(${virtualRow.start}px)` }} className="border-b border-border-subtle"><NoteCard note={note} isSelected={selectedNote?.id === note.id} isChecked={selectedIds.has(note.id)} onToggleChecked={toggleSelected} highlightQuery={searchQuery} onSelect={onSelectNote} onDelete={onDeleteNote} onArchive={onArchiveNote} onUnarchive={onUnarchiveNote} onDuplicate={onDuplicateNote} /></div> : null;
            })}
          </div>
        )}
      </div>
      <p id="notes-list-keys" className="sr-only">Use Up and Down arrow keys to move between notes, Home and End for the first and last.</p>
      <div className="sr-only" aria-live="polite" data-testid="note-position-announcement">{positionAnnouncement}</div>
      <LibraryLoadOlder table="notes" />
    </aside>
  );
}

/** Exactly what a selected export will hold, including notes the filters hide. */
function SelectedNotes({ notes, onToggle, onClear, onPrepareDigest, digestDisabled }: { readonly notes: Note[]; readonly onToggle: (id: string) => void; readonly onClear: () => void; readonly onPrepareDigest?: (ids: readonly string[]) => void; readonly digestDisabled?: boolean }) {
  return (
    <>
    <div className="flex items-start justify-between gap-2 text-caption text-text-secondary">
      <details className="min-w-0 flex-1">
        <summary className="cursor-pointer py-1">{countNotes(notes.length)} selected for export{onPrepareDigest ? " or digest" : ""}</summary>
        <ul aria-label="Selected notes" className="max-h-32 overflow-y-auto">
          {notes.map((note) => (
            <li key={note.id}><label className="flex items-center gap-2 py-1"><input type="checkbox" checked onChange={() => onToggle(note.id)} className="h-4 w-4 shrink-0" /><span className="truncate">{displayNoteTitle(note)}</span></label></li>
          ))}
        </ul>
      </details>
      <Button type="button" variant="ghost" size="sm" onClick={onClear}>Clear selection</Button>
    </div>
    {onPrepareDigest && notes.length >= 2 && (
      <Button type="button" variant="outline" size="sm" className="w-full" disabled={digestDisabled}
        onClick={() => onPrepareDigest(notes.map((note) => note.id))}>
        Prepare digest ({countNotes(notes.length)})
      </Button>
    )}
    </>
  );
}

function NotesEmptyState({ searchQuery, selectedTag, isCreating, onCreateNote, onClearTag }: { readonly searchQuery: string; readonly selectedTag: string | null; readonly isCreating: boolean; readonly onCreateNote: () => void; readonly onClearTag: () => void }) {
  if (selectedTag && !searchQuery) {
    return <div className="flex h-full min-h-64 flex-col items-center justify-center p-6 text-center" role="status" aria-live="polite"><div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-bg-elevated"><FileText className="h-6 w-6 text-text-tertiary" aria-hidden="true" /></div><h2 className="text-body-lg font-semibold text-text-primary">No notes match that tag</h2><p className="mt-1 max-w-xs text-small text-text-secondary">No notes are tagged #{selectedTag}. Your other notes are still here.</p><Button type="button" onClick={onClearTag} size="sm" variant="outline" className="mt-4">Clear tag filter</Button></div>;
  }
  return <div className="flex h-full min-h-64 flex-col items-center justify-center p-6 text-center" role="status" aria-live="polite"><div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-bg-elevated"><FileText className="h-6 w-6 text-text-tertiary" aria-hidden="true" /></div><h2 className="text-body-lg font-semibold text-text-primary">{searchQuery ? "No matches found" : "No notes yet"}</h2><p className="mt-1 max-w-xs text-small text-text-secondary">{searchQuery ? "Try a different keyword or clear your search." : "Create your first note to get started"}</p>{!searchQuery && <Button type="button" onClick={onCreateNote} disabled={isCreating} size="sm" className="mt-4"><Plus className="h-3.5 w-3.5" aria-hidden="true" />Create Note</Button>}</div>;
}

function ListViewButton({ active, onClick, children }: { readonly active: boolean; readonly onClick: () => void; readonly children: React.ReactNode }) {
  return <button type="button" onClick={onClick} aria-pressed={active} className={`min-h-11 flex-1 rounded-control border px-3 py-1 text-caption font-medium transition-colors focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus md:min-h-0 ${active ? "border-primary-500 bg-primary-50 text-text-primary" : "border-border-subtle bg-bg-elevated text-text-secondary hover:border-border-moderate hover:text-text-primary"}`}>{children}</button>;
}

function ArchivedEmptyState({ searchQuery, onShowActive }: { readonly searchQuery: string; readonly onShowActive: () => void }) {
  return <div className="flex h-full min-h-64 flex-col items-center justify-center p-6 text-center" role="status" aria-live="polite"><div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-bg-elevated"><Archive className="h-6 w-6 text-text-tertiary" aria-hidden="true" /></div><h2 className="text-body-lg font-semibold text-text-primary">{searchQuery ? "No archived notes match" : "No archived notes"}</h2><p className="mt-1 max-w-xs text-small text-text-secondary">{searchQuery ? "Try a different keyword or clear your search." : "Archive a note to keep it out of your active list without deleting it."}</p><Button type="button" onClick={onShowActive} size="sm" variant="outline" className="mt-4">Show active notes</Button></div>;
}
