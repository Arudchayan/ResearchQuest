import React from "react";
import { Archive, ArchiveRestore, Clock, Copy, Trash2 } from "lucide-react";
import { cn } from "../../lib/utils";
import type { Note } from "../../types/database";
import { highlightMatch } from "../../utils/highlight";
import { displayNoteTitle } from "../../utils/text";
import { isArchivedNote } from "../../utils/noteArchive";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";

const relativeTime = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

function formatRelativeTime(date: Date): string {
  const now = new Date();
  const seconds = Math.floor((now.getTime() - date.getTime()) / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  const weeks = Math.floor(days / 7);

  if (weeks > 0) return relativeTime.format(-weeks, "week");
  if (days > 0) return relativeTime.format(-days, "day");
  if (hours > 0) return relativeTime.format(-hours, "hour");
  if (minutes > 0) return relativeTime.format(-minutes, "minute");
  return relativeTime.format(0, "minute");
}

interface NoteCardProps {
  note: Note;
  isSelected: boolean;
  highlightQuery?: string;
  /** Chosen for a selected-notes export; the checkbox shows only with a toggle handler. */
  isChecked?: boolean;
  onToggleChecked?: (noteId: string) => void;
  onSelect: (note: Note, keyboardActivation: boolean) => void;
  onDelete: (noteId: string) => void;
  onArchive: (noteId: string) => void;
  onUnarchive: (noteId: string) => void;
  onDuplicate: (noteId: string) => void;
}

const ACTION_CLASS =
  "inline-flex min-h-11 min-w-11 items-center justify-center rounded-control p-1 text-text-tertiary transition-colors focus:opacity-100 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 md:min-h-0 md:min-w-0";
const HOVER_REVEAL = "md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100";

function CardAction({ label, tone, onClick, children, alwaysVisible = false }: {
  readonly label: string;
  /** Keep the action visible instead of revealing it on hover (desktop). */
  readonly alwaysVisible?: boolean;
  readonly tone: "neutral" | "danger";
  readonly onClick: (event: React.MouseEvent) => void;
  readonly children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={onClick}
          aria-label={label}
          className={cn(
            ACTION_CLASS,
            !alwaysVisible && HOVER_REVEAL,
            tone === "danger"
              ? "hover:bg-destructive-bg hover:text-destructive focus-visible:outline-destructive"
              : "hover:bg-bg-elevated hover:text-text-primary focus-visible:outline-focus",
          )}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent>
        <p>{label}</p>
      </TooltipContent>
    </Tooltip>
  );
}

export const NoteCard = React.memo(function NoteCard({
  note,
  isSelected,
  highlightQuery = "",
  isChecked = false,
  onToggleChecked,
  onSelect,
  onDelete,
  onArchive,
  onUnarchive,
  onDuplicate,
}: NoteCardProps) {
  const archived = isArchivedNote(note);

  const title = displayNoteTitle(note);
  const isPlaceholder = title === "Untitled Note";

  return (
    <div
      className={cn(
        "group relative min-w-0 border-l-4 p-4 transition-colors",
        isSelected
          ? "border-primary-500 bg-primary-50 hover:bg-primary-50"
          : "border-transparent hover:bg-bg-elevated",
      )}
    >
      <span
        aria-hidden="true"
        className="absolute inset-y-1 left-0 w-0.5 origin-left scale-x-0 bg-primary-500 transition-transform duration-fast ease-out group-hover:scale-x-100 group-focus-within:scale-x-100"
      />
      <div className="mb-1 flex min-w-0 items-start justify-between gap-2">
        {onToggleChecked && (
          <input
            type="checkbox"
            checked={isChecked}
            onChange={() => onToggleChecked(note.id)}
            aria-label={`Select ${title} for export`}
            className="mt-1 h-4 w-4 shrink-0"
          />
        )}
        <button
          type="button"
          data-note-card={note.id}
          aria-label={`Open note: ${title}`}
          aria-current={isSelected ? "true" : undefined}
          onClick={(event) => onSelect(note, event.detail === 0)}
          className="min-w-0 flex-1 cursor-pointer rounded-sm text-left focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:-outline-offset-2"
        >
          <h3
            className={cn(
              "truncate text-body font-medium",
              isPlaceholder ? "italic text-text-tertiary" : "text-text-primary",
            )}
          >
            {highlightMatch(title, highlightQuery)}
          </h3>
        </button>
        <div className="flex shrink-0 items-center">
          {archived ? (
            <CardAction label="Restore note" tone="neutral" alwaysVisible onClick={(event) => { event.stopPropagation(); onUnarchive(note.id); }}>
              <ArchiveRestore className="h-4 w-4" aria-hidden="true" />
            </CardAction>
          ) : (
            <CardAction label="Archive note" tone="neutral" onClick={(event) => { event.stopPropagation(); onArchive(note.id); }}>
              <Archive className="h-4 w-4" aria-hidden="true" />
            </CardAction>
          )}
          <CardAction label="Duplicate note" tone="neutral" onClick={(event) => { event.stopPropagation(); onDuplicate(note.id); }}>
            <Copy className="h-4 w-4" aria-hidden="true" />
          </CardAction>
          <CardAction label="Delete note" tone="danger" onClick={(event) => { event.stopPropagation(); onDelete(note.id); }}>
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </CardAction>
        </div>
      </div>

      <p className="mb-2 line-clamp-2 text-small text-text-secondary">
        {note.markdown_body ? highlightMatch(note.markdown_body, highlightQuery) : "No content..."}
      </p>

      {note.tags && note.tags.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1">
          {note.tags.map((tag) => (
            <span
              key={tag}
              className="rounded-control border border-border-subtle bg-bg-elevated px-2 py-0.5 text-caption font-medium text-text-secondary"
            >
              #{tag}
            </span>
          ))}
        </div>
      )}

      <div className="flex items-center gap-2 text-caption text-text-tertiary">
        {archived && <span className="rounded-control border border-border-subtle bg-bg-elevated px-2 py-0.5 font-medium text-text-secondary">Archived</span>}
        <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>
          {formatRelativeTime(new Date(note.updated_at))}
        </span>
      </div>
    </div>
  );
});
