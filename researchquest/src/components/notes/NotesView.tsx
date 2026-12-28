import { useCallback, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";

import { useNotes } from "../../hooks/useNotes";
import { useRecordCount } from "../../hooks/useRecordCount";
import { useRecordRoute } from "../../hooks/useRecordRoute";
import { useUndoDelete } from "../../hooks/useUndoDelete";
import { beforeRemoval, focusRecord, usingKeyboard } from "../../lib/recordFocus";
import { useAppStore } from "../../store/appStore";
import type { Note } from "../../types/database";
import { MARKDOWN_IMPORT_ACCEPT } from "../../utils/markdownImport";
import { SyncErrorNotice } from "../layout/SyncErrorNotice";
import { Button } from "../ui/button";
import { ConfirmDialog, useConfirmDialog } from "../ui/ConfirmDialog";
import { EmptyState } from "../ui/EmptyState";
import { Select } from "../ui/input";
import { LibraryLoadOlder } from "../ui/LibraryLoadOlder";
import { Menu, MenuItem, MenuSeparator, MenuSub } from "../ui/Menu";
import { RefreshMenuItem } from "../ui/RefreshMenuItem";
import { RouteUnavailableBanner } from "../ui/RouteUnavailable";
import { RowListSkeleton } from "../ui/RowList";
import { SegmentedControl } from "../ui/SegmentedControl";
import { ScrollPane, SplitView } from "../ui/SplitView";
import { FilterField, Toolbar } from "../ui/Toolbar";
import { ViewHeader } from "../ui/ViewHeader";
import { NewNoteItems } from "./NewNoteItems";
import { NoteComposer } from "./NoteComposer";
import { exportNotes, NOTE_EXPORTS } from "./noteExport";
import { NotePage } from "./NotePage";
import { NoteRows, type NoteActions } from "./NoteRows";
import { ResumeDraftBanner } from "./ResumeDraftBanner";
import { useNoteArchive } from "./useNoteArchive";
import { useNoteCompose } from "./useNoteCompose";
import { useNoteDuplicate } from "./useNoteDuplicate";
import { NOTE_SORTS, useNoteList, type NoteList } from "./useNoteList";

const finePointer = () => window.matchMedia?.("(pointer: fine)").matches ?? false;

function NoteToolbar({ list, inputRef }: { list: NoteList; inputRef: React.Ref<HTMLInputElement> }) {
  return (
    <Toolbar
      noun="notes"
      search={{ value: list.searchInput, onChange: list.setSearchInput, placeholder: "Search titles and text", inputRef }}
      filters={(
        <>
          <FilterField label="Show">
            <SegmentedControl
              label="Show"
              value={list.filters.show}
              onChange={(show) => list.setFilters({ show, tag: "" })}
              options={[{ value: "active", label: "Active" }, { value: "archived", label: `Archived (${list.archivedCount})` }]}
            />
          </FilterField>
          {list.tags.length > 0 && (
            <FilterField label="Tag">
              <Select aria-label="Tag" value={list.filters.tag} onChange={(event) => list.setFilters({ ...list.filters, tag: event.target.value })}>
                <option value="">Any tag</option>
                {list.tags.map((tag) => <option key={tag} value={tag}>#{tag}</option>)}
              </Select>
            </FilterField>
          )}
        </>
      )}
      active={list.active}
      onClearFilters={list.clearFilters}
      sort={{ value: list.sort, onChange: list.setSort, options: NOTE_SORTS }}
    />
  );
}

/** What stands in for the rows when there are none to show. */
function NoNotes({ list, onNew, onClear }: { list: NoteList; onNew: () => void; onClear: () => void }) {
  if (list.query || list.filters.tag) {
    return (
      <EmptyState
        title="No notes match"
        description="Try other words, or take a filter away."
        action={<Button type="button" variant="outline" onClick={onClear}>Clear search and filters</Button>}
      />
    );
  }
  return list.filters.show === "archived" ? (
    <EmptyState
      title="No archived notes"
      description="Archiving keeps a note out of the list without deleting it."
      action={<Button type="button" variant="outline" onClick={onClear}>Show active notes</Button>}
    />
  ) : (
    <EmptyState
      title="No notes yet"
      description="Write what you make of what you read. Notes can cite your papers."
      action={<Button type="button" onClick={onNew}>New note</Button>}
    />
  );
}

export function NotesView() {
  const { selected, setSelected, userId, syncError } = useAppStore(
    useShallow((state) => ({
      selected: state.selectedNote,
      setSelected: state.setSelectedNote,
      userId: state.user?.id,
      syncError: state.dataSyncErrors?.notes ?? null,
    })),
  );
  const { notes, loading, createNote, deleteNote, restoreNote, archiveNote, unarchiveNote } = useNotes(userId);
  const list = useNoteList(notes, selected);
  const { shown } = list;
  const count = useRecordCount("notes", notes.length - list.archivedCount);
  const searchRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const { confirm, isOpen, config } = useConfirmDialog();

  const route = useRecordRoute("notes", selected, setSelected);
  /** The note that was opened with a pointer, and so takes the cursor. */
  const pointed = useRef<string | null>(null);
  const openNote = useCallback((note: Note) => {
    pointed.current = !usingKeyboard() && finePointer() ? note.id : null;
    route.open(note);
  }, [route.open]);

  const { duplicateNote, copyNotice, dismissCopyNotice } = useNoteDuplicate({ createNote, openNote });
  const onDiscarded = useCallback(() => searchRef.current?.focus(), []);
  const { compose, hasParkedDraft, resumeDraft, setCompose, isCreating, startBlank, startTemplate, importMarkdown, cancelCompose, leaveCompose, commitCompose } = useNoteCompose({
    userId, confirm, createNote, setSelectedNote: setSelected, selectedNoteId: selected?.id, openNote, onDiscarded,
  });
  const resume = hasParkedDraft ? resumeDraft : null;

  const openFromList = useCallback((note: Note) => {
    const left = leaveCompose();
    if (typeof left !== "boolean") void left.then((proceed) => { if (proceed) openNote(note); });
    else if (left) openNote(note);
  }, [leaveCompose, openNote]);

  const { handleDeleteWithUndo } = useUndoDelete(
    async (note: Note) => {
      const deleted = await deleteNote(note.id);
      // The open note closes only once the delete is confirmed; a rejected
      // delete leaves it open.
      if (deleted && useAppStore.getState().selectedNote?.id === note.id) setSelected(null);
      return deleted;
    },
    (note: Note) => restoreNote(note),
    { entityLabel: "Note" },
  );
  const { handleArchive, handleUnarchive } = useNoteArchive({ archiveNote, unarchiveNote });
  const actions: NoteActions = {
    onDuplicate: duplicateNote,
    onArchive: (id) => {
      // Its row leaves this list; focus must not leave with it.
      if (useAppStore.getState().selectedNote?.id !== id) beforeRemoval(id)();
      handleArchive(id);
    },
    onUnarchive: handleUnarchive,
    onDelete: (note) => void handleDeleteWithUndo(note),
  };

  // `null` while selection mode is off. Held by id, so a note stays picked
  // however the list is searched, filtered or sorted.
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  const pick = useCallback((id: string) => setPicked((current) => {
    const next = new Set(current);
    if (!next.delete(id)) next.add(id);
    return next;
  }), []);
  const pickedNotes = picked ? notes.filter((note) => picked.has(note.id)) : [];
  const hidden = pickedNotes.filter((note) => !shown.includes(note)).length;
  const stopPicking = () => {
    const first = shown.find((note) => picked?.has(note.id)) ?? shown[0];
    setPicked(null);
    if (first) focusRecord(first.id);
  };

  const clearAll = () => {
    list.setSearchInput("");
    list.clearFilters();
    searchRef.current?.focus();
  };

  const more = (
    <>
      <NewNoteItems onTemplate={(template) => void startTemplate(template)} onImport={() => fileRef.current?.click()} />
      <MenuSeparator />
      <MenuItem
        disabled={shown.length === 0}
        onSelect={() => {
          if (selected) route.close();
          setPicked(new Set());
          if (shown[0]) focusRecord(shown[0].id);
        }}
      >
        Select notes
      </MenuItem>
      <MenuSub label="Export">
        {NOTE_EXPORTS.map(([format, name]) => (
          <MenuItem key={format} onSelect={() => exportNotes(shown, format)}>{name}</MenuItem>
        ))}
      </MenuSub>
      <MenuSeparator />
      <RefreshMenuItem resource="notes" />
    </>
  );

  return (
    <>
      <SplitView
        focus="record"
        inspector={compose ? (
          <NoteComposer draft={compose} isCreating={isCreating} onChange={setCompose} onCreate={() => void commitCompose()} onCancel={() => void cancelCompose()} />
        ) : selected && (
          <NotePage
            note={selected}
            cursorInText={pointed.current === selected.id}
            onClose={route.close}
            copyNotice={copyNotice}
            onDismissCopyNotice={dismissCopyNotice}
            onOpenOriginal={(id) => {
              const original = useAppStore.getState().notes.find((note) => note.id === id);
              if (original) openNote(original);
            }}
            onResumeDraft={resume}
            {...actions}
          />
        )}
      >
        <ViewHeader
          title="Notes"
          count={count}
          matches={list.query || list.filters.tag ? shown.length : undefined}
          countLabel="notes"
          more={picked ? undefined : more}
          action={picked
            ? <Button key="done" type="button" variant="outline" onClick={stopPicking}>Done</Button>
            : <Button key="new" type="button" disabled={isCreating} onClick={() => void startBlank()}>New note</Button>}
        />
        <NoteToolbar list={list} inputRef={searchRef} />
        <SyncErrorNotice error={syncError} className="mx-4 my-2 md:mx-6" />
        <RouteUnavailableBanner resource="notes" hasSelection={Boolean(selected)} className="mx-4 my-2 md:mx-6" />
        {resume && <ResumeDraftBanner onResume={resume} />}
        <ScrollPane
          onKeyDown={(event) => {
            if (!picked || event.key !== "Escape" || event.defaultPrevented) return;
            event.preventDefault();
            stopPicking();
          }}
        >
          {loading && notes.length === 0 ? (
            <RowListSkeleton label="Loading notes" />
          ) : shown.length > 0 ? (
            <NoteRows
              notes={shown}
              query={list.query}
              selectedId={selected?.id}
              picked={picked}
              onOpen={openFromList}
              onPick={pick}
              {...actions}
            />
          ) : (
            !syncError && <NoNotes list={list} onNew={() => void startBlank()} onClear={clearAll} />
          )}
          <LibraryLoadOlder table="notes" />
        </ScrollPane>
        {picked && (
          <div role="group" aria-label="Selected notes" className="gutter flex shrink-0 flex-wrap items-center gap-2 border-t border-border-subtle py-2 text-small">
            <p role="status" className="mr-auto">
              {picked.size} selected{hidden > 0 && `, ${hidden} not shown`}
            </p>
            <Button type="button" variant="ghost" disabled={picked.size === 0} onClick={() => setPicked(new Set())}>Clear selection</Button>
            <Menu trigger={<Button type="button" variant="outline" disabled={picked.size === 0}>Export selected</Button>}>
              {NOTE_EXPORTS.map(([format, name]) => (
                <MenuItem key={format} onSelect={() => exportNotes(pickedNotes, format)}>{name}</MenuItem>
              ))}
            </Menu>
          </div>
        )}
      </SplitView>
      {/* Outside the menu, which unmounts when an item is chosen. */}
      <input
        ref={fileRef}
        type="file"
        accept={MARKDOWN_IMPORT_ACCEPT}
        className="hidden"
        data-testid="markdown-import-input"
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Cleared so choosing the same file again is a change.
          event.target.value = "";
          if (file) void importMarkdown(file);
        }}
      />
      <ConfirmDialog
        isOpen={isOpen}
        onClose={config.onClose || (() => {})}
        onConfirm={config.onConfirm || (() => {})}
        title={config.title || ""}
        message={config.message || ""}
        {...(config.confirmText !== undefined ? { confirmText: config.confirmText } : {})}
        {...(config.cancelText !== undefined ? { cancelText: config.cancelText } : {})}
        {...(config.variant !== undefined ? { variant: config.variant } : {})}
        {...(config.isLoading !== undefined ? { isLoading: config.isLoading } : {})}
      />
    </>
  );
}
