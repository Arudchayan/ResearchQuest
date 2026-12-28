import type { ConflictChoice } from "../hooks/useNoteSave";
import type { Note } from "../../../types/database";

const BUTTON = "inline-flex min-h-11 items-center rounded-control border border-border-moderate px-3 text-caption font-medium text-text-secondary transition-colors hover:bg-bg-elevated hover:text-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2 md:min-h-0 md:py-1";

interface DraftNoticeProps {
  readonly savedAt: string | null;
  readonly onRestore: () => void;
  readonly onDiscard: () => void;
}

export function DraftNotice({ savedAt, onRestore, onDiscard }: DraftNoticeProps) {
  const when = savedAt && new Date(savedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  return (
    <div role="status" className="flex flex-wrap items-center gap-3 border-b border-border-subtle bg-bg-elevated px-4 py-2 text-caption text-text-secondary sm:px-6">
      <span className="min-w-0 flex-1">Unsaved edits from {when ?? "an earlier session"} were found for this note.</span>
      <button type="button" className={BUTTON} onClick={onRestore}>Restore draft</button>
      <button type="button" className={BUTTON} onClick={onDiscard}>Discard draft</button>
    </div>
  );
}

interface ConflictNoticeProps {
  /** The version stored now, to compare with the text in the editor. */
  readonly theirs: Pick<Note, "title" | "markdown_body"> | null;
  readonly onResolve: (choice: ConflictChoice) => void;
}

export function ConflictNotice({ theirs, onResolve }: ConflictNoticeProps) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 border-b border-border-subtle bg-bg-elevated px-4 py-2 text-caption text-text-secondary sm:px-6">
      <span className="min-w-0 flex-1">This note was changed in another tab or device. Your edits are kept here and were not saved.</span>
      <button type="button" className={BUTTON} onClick={() => onResolve("remote")}>Use remote</button>
      <button type="button" className={BUTTON} onClick={() => onResolve("local")}>Keep mine</button>
      <button type="button" className={BUTTON} onClick={() => onResolve("copy")}>Copy mine to a new note</button>
      <details className="w-full">
        <summary className="inline-flex min-h-6 cursor-pointer items-center rounded-control font-medium hover:text-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus">Show the other version</summary>
        {/* Focusable, so a long note can be scrolled by keyboard. */}
        <div tabIndex={0} role="region" aria-label="The other version" className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-control border border-border-subtle bg-bg-surface p-3 text-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus">
          <p className="font-medium">{theirs?.title || "Untitled"}</p>
          {theirs?.markdown_body || "This version is empty."}
        </div>
      </details>
    </div>
  );
}
